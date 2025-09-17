require('dotenv').config();
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const cron = require('node-cron');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false
});

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

async function sendReminder(appt, type) {
  // type: '24h' or '1h'
  const when = type === '24h' ? '24 hours' : '1 hour';
  const to = appt.email;
  try {
    await transporter.sendMail({
      from: process.env.FROM_EMAIL,
      to,
      subject: `Reminder: your appointment in ${when} - ${appt.event_type}`,
      text: `Hi ${appt.name || ''},\n\nThis is a friendly reminder that your appointment for ${appt.event_type} is scheduled at ${new Date(appt.date_time).toLocaleString()}.\n\nRegards.`
    });
    console.log('Sent', type, 'reminder to', to, 'for appt', appt.id);
  } catch (err) {
    console.error('Failed to send reminder', err && err.message);
    throw err;
  }
}

async function processReminders() {
  const client = await pool.connect();
  try {
    // 24h reminders
    const res24 = await client.query(
      `SELECT a.*, u.email, u.name FROM appointments a JOIN users u ON a.user_id = u.id
       WHERE a.status = 'approved' AND a.reminder_24_sent = false
         AND a.date_time > now() AND a.date_time <= now() + interval '24 hours'`
    );
    for (const row of res24.rows) {
      try {
        await sendReminder(row, '24h');
        await client.query('UPDATE appointments SET reminder_24_sent = true WHERE id = $1', [row.id]);
      } catch (err) {
        console.error('Error sending 24h reminder for', row.id, err && err.message);
      }
    }

    // 1h reminders
    const res1 = await client.query(
      `SELECT a.*, u.email, u.name FROM appointments a JOIN users u ON a.user_id = u.id
       WHERE a.status = 'approved' AND a.reminder_1_sent = false
         AND a.date_time > now() AND a.date_time <= now() + interval '1 hour'`
    );
    for (const row of res1.rows) {
      try {
        await sendReminder(row, '1h');
        await client.query('UPDATE appointments SET reminder_1_sent = true WHERE id = $1', [row.id]);
      } catch (err) {
        console.error('Error sending 1h reminder for', row.id, err && err.message);
      }
    }

  } catch (err) {
    console.error('processReminders error', err && err.message);
  } finally {
    client.release();
  }
}

const schedule = process.env.REMINDER_CRON || '*/15 * * * *';
console.log('Reminder worker scheduled:', schedule);

cron.schedule(schedule, () => {
  console.log('Running reminder job at', new Date().toISOString());
  processReminders();
});

// also run immediately once
processReminders().catch(err => console.error(err));
