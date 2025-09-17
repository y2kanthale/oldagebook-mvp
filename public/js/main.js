// public/js/main.js
document.addEventListener('DOMContentLoaded', () => {
  // Booking flow controls
  const step1 = document.getElementById('step-1');
  const step2 = document.getElementById('step-2');
  const step3 = document.getElementById('step-3');

  const toPersonal = document.getElementById('to-personal');
  const backToBook = document.getElementById('back-to-book');
  const confirmBook = document.getElementById('confirm-book');

  toPersonal && toPersonal.addEventListener('click', () => {
    const date = document.getElementById('date').value;
    const time = document.getElementById('time').value;
    if (!date || !time) {
      alert('Select date and time');
      return;
    }
    step1.classList.add('hidden');
    step2.classList.remove('hidden');
  });

  backToBook && backToBook.addEventListener('click', () => {
    step2.classList.add('hidden');
    step1.classList.remove('hidden');
  });

  confirmBook && confirmBook.addEventListener('click', async () => {
    const event_type = document.getElementById('event_type').value;
    const date = document.getElementById('date').value;
    const time = document.getElementById('time').value;
    const notes = document.getElementById('notes').value;
    const name = document.getElementById('name').value;
    const email = document.getElementById('email').value;
    const phone = document.getElementById('phone').value;

    if (!email) {
      alert('Email required');
      return;
    }

    const payload = { event_type, date, time, notes, name, email, phone };
    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Failed to create');
        return;
      }
      // show confirmation
      step2.classList.add('hidden');
      step3.classList.remove('hidden');
      document.getElementById('conf-summary').innerText = `${event_type} on ${date} ${time}. Confirmation sent to ${email}.`;
      const addCalendar = document.getElementById('add-calendar');
      addCalendar.href = `mailto:${email}?subject=Appointment:${encodeURIComponent(event_type)}&body=Your appointment for ${event_type} on ${date} ${time}`;
    } catch (err) {
      console.error(err);
      alert('Network error');
    }
  });

  // My appointments lookup
  const lookupBtn = document.getElementById('lookup-btn');
  if (lookupBtn) {
    lookupBtn.addEventListener('click', async () => {
      const email = document.getElementById('lookup-email').value;
      if (!email) return alert('Enter email');
      const res = await fetch(`/api/appointments?email=${encodeURIComponent(email)}`);
      if (!res.ok) {
        const err = await res.json();
        return alert(err.error || 'Failed');
      }
      const { appointments } = await res.json();
      const container = document.getElementById('appointments');
      container.innerHTML = '';
      if (!appointments || appointments.length === 0) container.innerHTML = '<p class="text-sm text-gray-600">No appointments found.</p>';
      appointments.forEach(a => {
        const card = document.createElement('div');
        card.className = 'p-3 border rounded';
        card.innerHTML = `
          <div class="flex justify-between">
            <div>
              <div class="font-medium">${a.event_type}</div>
              <div class="text-sm text-gray-600">${new Date(a.date_time).toLocaleString()}</div>
            </div>
            <div class="text-sm ${a.status === 'approved' ? 'text-green-600' : a.status === 'cancelled' ? 'text-red-600' : 'text-yellow-600'}">
              ${a.status}
            </div>
          </div>
          <div class="text-xs text-gray-600 mt-2">${a.notes || ''}</div>
        `;
        container.appendChild(card);
      });
    });
  }

  // Admin login + panel (JWT)
  const adminLoginBtn = document.getElementById('admin-login');
  if (adminLoginBtn) {
    adminLoginBtn.addEventListener('click', async () => {
      const email = document.getElementById('admin-email').value;
      const password = document.getElementById('admin-password').value;
      const msg = document.getElementById('admin-login-msg');
      msg.classList.add('hidden');
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) {
        msg.innerText = data.error || 'Login failed';
        msg.classList.remove('hidden');
        return;
      }
      // store token
      localStorage.setItem('admin_token', data.token);
      document.getElementById('login-box').classList.add('hidden');
      document.getElementById('panel').classList.remove('hidden');
      loadAdminList();
    });
  }

  const adminLogoutBtn = document.getElementById('admin-logout');
  if (adminLogoutBtn) {
    adminLogoutBtn.addEventListener('click', async () => {
      localStorage.removeItem('admin_token');
      location.reload();
    });
  }

  async function loadAdminList() {
    const el = document.getElementById('admin-list');
    el.innerHTML = 'Loading...';
    const token = localStorage.getItem('admin_token');
    if (!token) {
      el.innerHTML = '<div class="text-red-600">Not logged in</div>';
      return;
    }
    const res = await fetch('/api/admin/appointments', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) {
      el.innerHTML = '<div class="text-red-600">Unauthorized or error. Login required.</div>';
      return;
    }
    const { appointments } = await res.json();
    if (!appointments || appointments.length === 0) {
      el.innerHTML = '<div class="text-sm text-gray-600">No appointments yet.</div>';
      return;
    }
    el.innerHTML = '';
    appointments.forEach(a => {
      const wrap = document.createElement('div');
      wrap.className = 'border p-3 rounded flex justify-between items-start gap-3';
      wrap.innerHTML = `
        <div>
          <div class="font-medium">${a.event_type} <span class="text-xs text-gray-500">(${new Date(a.date_time).toLocaleString()})</span></div>
          <div class="text-sm text-gray-600">${a.name || a.email} • ${a.phone || ''}</div>
          <div class="text-xs text-gray-600 mt-1">${a.notes || ''}</div>
        </div>
        <div class="flex flex-col gap-2">
          <select data-id="${a.id}" class="status-select border rounded p-1">
            <option ${a.status === 'pending' ? 'selected' : ''} value="pending">pending</option>
            <option ${a.status === 'approved' ? 'selected' : ''} value="approved">approved</option>
            <option ${a.status === 'cancelled' ? 'selected' : ''} value="cancelled">cancelled</option>
            <option ${a.status === 'completed' ? 'selected' : ''} value="completed">completed</option>
          </select>
          <button data-id="${a.id}" class="update-btn border px-2 py-1 rounded text-sm">Update</button>
        </div>
      `;
      el.appendChild(wrap);
    });

    // attach update handlers
    document.querySelectorAll('.update-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = btn.getAttribute('data-id');
        const sel = document.querySelector(`select[data-id="${id}"]`);
        const status = sel.value;
        const token = localStorage.getItem('admin_token');
        const res = await fetch(`/api/admin/appointments/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({ status })
        });
        if (!res.ok) {
          alert('Failed');
          return;
        }
        alert('Updated');
        loadAdminList();
      });
    });

  }

  // auto-show admin panel if token exists
  if (localStorage.getItem('admin_token')) {
    const loginBox = document.getElementById('login-box');
    const panel = document.getElementById('panel');
    if (loginBox && panel) {
      loginBox.classList.add('hidden');
      panel.classList.remove('hidden');
      loadAdminList();
    }
  }

});
