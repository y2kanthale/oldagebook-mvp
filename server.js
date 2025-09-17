require('dotenv').config();
const express = require('express');
const path = require('path');
const { pool, init } = require('./db');
const bodyParser = require('body-parser');
const nodemailer = require('nodemailer');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const fs = require('fs');

const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || 'change_this_secret';

async function start() {
  await init();

  // create admin if provided in .env
  if (process.env.ADMIN_EMAIL) {
    const client = await pool.connect();
    try {
      const existing = await client.query('SELECT * FROM admins WHERE email = $1', [process.env.ADMIN_EMAIL]);
      if (existing.rowCount === 0) {
        const plain = process.env.ADMIN_PASSWORD || 'admin123';
        const hash = await bcrypt.hash(plain, 10);
        await client.query('INSERT INTO admins (email, password_hash) VALUES ($1, $2)', [process.env.ADMIN_EMAIL, hash]);
        console.log('Admin user created with email', process.env.ADMIN_EMAIL);
        if (!process.env.ADMIN_PASSWORD) {
          console.log('Default admin password: admin123. Change ADMIN_PASSWORD in .env for production.');
        }
      }
    } finally {
      client.release();
    }
  }

  // mailer
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: false,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  const app = express();
  app.use(bodyParser.urlencoded({ extended: true }));
  app.use(bodyParser.json());

  // serve static frontend
  app.use(express.static(path.join(__dirname, 'public')));

  // helper: generate ICS string (UTC)
  function toICSDate(dt) {
    // dt: Date object
    const pad = (n) => String(n).padStart(2, '0');
    return dt.getUTCFullYear() +
      pad(dt.getUTCMonth() + 1) +
      pad(dt.getUTCDate()) + 'T' +
      pad(dt.getUTCHours()) +
      pad(dt.getUTCMinutes()) +
      pad(dt.getUTCSeconds()) + 'Z';
  }

  function generateICS({ uid, title, start, end, description, organizer }) {
    const dtstamp = toICSDate(new Date());
    const dtstart = toICSDate(new Date(start));
    const dtend = toICSDate(new Date(end));
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//OldAgeHome//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${dtstart}`,
      `DTEND:${dtend}`,
      `SUMMARY:${(title || '').replace(/\n/g, '\\n')}`,
      `DESCRIPTION:${(description || '').replace(/\n/g, '\\n')}`,
      `ORGANIZER:${organizer || ''}`,
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
  }

  // API: create appointment (create user automatically if email not found)
  app.post('/api/appointments', async (req, res) => {
    try {
      const { event_type, date, time, notes, name, email, phone } = req.body;
      if (!event_type || !date || !time || !email) {
        return res.status(400).json({ error: 'event_type, date, time and email are required' });
      }
      const local = new Date(`${date}T${time}`);
      if (isNaN(local.getTime())) return res.status(400).json({ error: 'Invalid date/time' });
      const iso = local.toISOString(); // store as UTC timestamp

      const client = await pool.connect();
      try {
        // find or create user by email
        let userRes = await client.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
        let user;
        if (userRes.rowCount === 0) {
          const insert = await client.query('INSERT INTO users (name, email, phone) VALUES ($1, $2, $3) RETURNING *', [name || '', email.toLowerCase(), phone || '']);
          user = insert.rows[0];
        } else {
          user = userRes.rows[0];
          // update name/phone if provided
          if ((name && name !== user.name) || (phone && phone !== user.phone)) {
            await client.query('UPDATE users SET name=$1, phone=$2 WHERE id=$3', [name || user.name, phone || user.phone, user.id]);
          }
        }

        const insertAppt = await client.query(
          'INSERT INTO appointments (user_id, event_type, date_time, notes) VALUES ($1, $2, $3, $4) RETURNING *',
          [user.id, event_type, iso, notes || '']
        );
        const appt = insertAppt.rows[0];

        // send confirmation email with ICS
        try {
          const start = new Date(iso);
          const end = new Date(start.getTime() + 60 * 60 * 1000); // default 1 hour
          const ics = generateICS({
            uid: `${appt.id}@oldagehome`,
            title: `${appt.event_type} at Old Age Home`,
            start,
            end,
            description: appt.notes || '',
            organizer: process.env.FROM_EMAIL || 'Old Age Home <noreply@example.com>'
          });

          await transporter.sendMail({
            from: process.env.FROM_EMAIL,
            to: email,
            subject: `Appointment confirmation - ${appt.event_type}`,
            text: `Hi ${name || ''},\n\nYour appointment for ${appt.event_type} is confirmed for ${local.toLocaleString()}.\n\nThank you.`,
            attachments: [
              { filename: 'appointment.ics', content: ics }
            ]
          });
        } catch (err) {
          console.error('Email send failed', err && err.message);
        }

        // return appointment with user info
        const full = await client.query('SELECT a.*, u.name, u.email, u.phone FROM appointments a JOIN users u ON a.user_id = u.id WHERE a.id = $1', [appt.id]);
        res.json({ success: true, appointment: full.rows[0] });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Get appointments by donor email (for "My Appointments")
  app.get('/api/appointments', async (req, res) => {
    try {
      const { email } = req.query;
      if (!email) return res.status(400).json({ error: 'email required' });
      const client = await pool.connect();
      try {
        const appts = await client.query(
          `SELECT a.*, u.name, u.email, u.phone FROM appointments a JOIN users u ON a.user_id = u.id WHERE u.email = $1 ORDER BY date_time DESC`,
          [email.toLowerCase()]
        );
        res.json({ appointments: appts.rows });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Admin login -> returns JWT
  app.post('/api/admin/login', async (req, res) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) return res.status(400).json({ error: 'email/password required' });
      const client = await pool.connect();
      try {
        const adminRes = await client.query('SELECT * FROM admins WHERE email = $1', [email]);
        if (adminRes.rowCount === 0) return res.status(401).json({ error: 'invalid creds' });
        const admin = adminRes.rows[0];
        const ok = await bcrypt.compare(password, admin.password_hash);
        if (!ok) return res.status(401).json({ error: 'invalid creds' });
        const token = jwt.sign({ id: admin.id, email: admin.email }, ADMIN_JWT_SECRET, { expiresIn: '7d' });
        res.json({ success: true, token });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'server error' });
    }
  });

  function requireAdmin(req, res, next) {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ error: 'unauthorized' });
    const token = auth.split(' ')[1];
    try {
      const payload = jwt.verify(token, ADMIN_JWT_SECRET);
      req.admin = payload;
      return next();
    } catch (err) {
      return res.status(401).json({ error: 'unauthorized' });
    }
  }

  // Get all appointments (admin only)
  app.get('/api/admin/appointments', requireAdmin, async (req, res) => {
    const client = await pool.connect();
    try {
      const appts = await client.query(`SELECT a.*, u.name, u.email, u.phone FROM appointments a JOIN users u ON a.user_id = u.id ORDER BY date_time DESC`);
      res.json({ appointments: appts.rows });
    } finally {
      client.release();
    }
  });

  // Update appointment status (approve/cancel)
  app.patch('/api/admin/appointments/:id', requireAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      if (!['approved', 'cancelled', 'completed', 'pending'].includes(status)) {
        return res.status(400).json({ error: 'invalid status' });
      }
      const client = await pool.connect();
      try {
        await client.query('UPDATE appointments SET status = $1 WHERE id = $2', [status, id]);
        const apptRes = await client.query('SELECT a.*, u.name, u.email, u.phone FROM appointments a JOIN users u ON a.user_id = u.id WHERE a.id = $1', [id]);
        const appt = apptRes.rows[0];

        // notify donor of status update
        try {
          await transporter.sendMail({
            from: process.env.FROM_EMAIL,
            to: appt.email,
            subject: `Appointment ${status} - ${appt.event_type}`,
            text: `Hi ${appt.name || ''},\n\nYour appointment for ${appt.event_type} on ${new Date(appt.date_time).toLocaleString()} has been updated to: ${status}.\n\nRegards.`
          });
        } catch (err) {
          console.error('Failed to send status email', err && err.message);
        }

        res.json({ success: true, appointment: appt });
      } finally {
        client.release();
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'server error' });
    }
  });

  // fallback to frontend index
  app.get('*', (req, res) => {
    const indexPath = path.join(__dirname, 'public', 'index.html');
    if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
    res.send('Old Age Home Booking MVP');
  });

  app.listen(PORT, () => {
    console.log(`Server running at ${BASE_URL}`);
  });
}

start().catch(err => {
  console.error(err);
  process.exit(1);
});
