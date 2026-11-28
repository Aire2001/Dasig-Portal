const express = require('express');
const supabase = require('../lib/supabase');
const { verifyToken, requireRole } = require('../middleware/auth');
const { sendEventRegistrationEmail, sendEventCancellationEmail } = require('../lib/mailer');

const router = express.Router();

// GET /api/events — list with pagination, category filter, search
router.get('/', async (req, res) => {
  const { category, search, page = 1, limit = 100 } = req.query;

  let query = supabase
    .from('events')
    .select('*, registrations:event_registrations(count)', { count: 'exact' });
  if (category && category !== 'All') query = query.eq('category', category);
  if (search) query = query.ilike('title', `%${search}%`);

  const offset = (Number(page) - 1) * Number(limit);
  query = query.order('id').range(offset, offset + Number(limit) - 1);

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: error.message });

  // Sync enrolled counter with actual registration count
  const events = (data || []).map(ev => ({
    ...ev,
    enrolled: ev.registrations?.[0]?.count ?? ev.enrolled,
    registrations: undefined,
  }));

  res.json({ data: events, total: count, page: Number(page), limit: Number(limit) });
});

// GET /api/events/:id
router.get('/:id', async (req, res) => {
  const { data, error } = await supabase.from('events').select('*').eq('id', req.params.id).single();
  if (error) return res.status(404).json({ error: 'Event not found' });
  res.json(data);
});

// Today's date in the Philippines (YYYY-MM-DD), used for date and deadline rules
const phToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
// Event dates are stored either as ISO dates (2026-12-12) or as text ("Sep 28, 2026", "Sep 18–20, 2026",
// "Sep 30 – Oct 2, 2026"). eventDays() turns both into { start, end } as YYYY-MM-DD so they compare correctly.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const eventDays = (raw) => {
  if (!raw) return null;
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) { const d = `${iso[1]}-${iso[2]}-${iso[3]}`; return { start: d, end: d }; }
  const t = s.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:\s*[–—-]\s*(?:([A-Za-z]{3,})\.?\s+)?(\d{1,2}))?,?\s+(\d{4})/);
  if (t) {
    const m1 = MONTHS[t[1].slice(0, 3).toLowerCase()];
    const m2 = t[3] ? MONTHS[t[3].slice(0, 3).toLowerCase()] : m1;
    if (m1 && m2) return { start: ymd(t[5], m1, t[2]), end: ymd(t[5], m2, t[4] || t[2]) };
  }
  return null;
};
const badCapacity = (t) => !Number.isInteger(Number(t)) || Number(t) < 1;
// BR-EM-01: the registration deadline must be before the event date (checked by calendar day)
const badDeadline = (deadline, date) => {
  const dl = eventDays(deadline), ev = eventDays(date);
  return Boolean(dl && ev && dl.end >= ev.start);
};

// POST /api/events — create (ADMIN only)
router.post('/', verifyToken, requireRole('ADMIN'), async (req, res) => {
  const { title, date, venue, organizer, category, total, description, registration_deadline, start_time, end_time } = req.body;
  if (!title || !date || !venue || !organizer || !category || !total) {
    return res.status(400).json({ error: 'title, date, venue, organizer, category and total are required' });
  }
  if (badCapacity(total)) return res.status(400).json({ error: 'Capacity must be a whole number of at least 1' });
  if (badDeadline(registration_deadline, date)) return res.status(400).json({ error: 'Registration deadline must be before the event date' });
  const { data, error } = await supabase.from('events').insert({
    title, date, venue, organizer, category,
    enrolled: 0, total: Number(total),
    description: description || null,
    registration_deadline: registration_deadline || null,
    start_time: start_time || null,
    end_time: end_time || null,
  }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// PUT /api/events/:id — update (ADMIN only)
router.put('/:id', verifyToken, requireRole('ADMIN'), async (req, res) => {
  const { title, date, venue, organizer, category, total, description, registration_deadline, start_time, end_time } = req.body;
  const updates = {};
  if (title !== undefined) updates.title = title;
  if (date !== undefined) updates.date = date;
  if (venue !== undefined) updates.venue = venue;
  if (organizer !== undefined) updates.organizer = organizer;
  if (category !== undefined) updates.category = category;
  if (total !== undefined) {
    if (badCapacity(total)) return res.status(400).json({ error: 'Capacity must be a whole number of at least 1' });
    updates.total = Number(total);
  }
  if (badDeadline(registration_deadline, date)) return res.status(400).json({ error: 'Registration deadline must be before the event date' });
  if (description !== undefined) updates.description = description;
  if (registration_deadline !== undefined) updates.registration_deadline = registration_deadline || null;
  if (start_time !== undefined) updates.start_time = start_time || null;
  if (end_time !== undefined) updates.end_time = end_time || null;

  const { data, error } = await supabase.from('events').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(404).json({ error: 'Event not found' });
  res.json(data);
});

// DELETE /api/events/:id — delete (ADMIN only)
router.delete('/:id', verifyToken, requireRole('ADMIN'), async (req, res) => {
  const { error } = await supabase.from('events').delete().eq('id', req.params.id);
  if (error) return res.status(404).json({ error: 'Event not found' });
  res.json({ message: 'Event deleted' });
});

// POST /api/events/:id/register — register user for event
router.post('/:id/register', verifyToken, async (req, res) => {
  const eventId = Number(req.params.id);
  const { data: ev } = await supabase.from('events')
    .select('id,enrolled,total,title,date,venue,organizer,category,description,start_time,end_time,registration_deadline')
    .eq('id', eventId)
    .single();
  if (!ev) return res.status(404).json({ error: 'Event not found' });

  // BR: no registration for past events or after the registration deadline
  const today = phToday();
  const days = eventDays(ev.date);
  if (days && days.end < today) {
    return res.status(400).json({ error: 'This event has already taken place' });
  }
  const deadline = eventDays(ev.registration_deadline);
  if (deadline && deadline.end < today) {
    return res.status(400).json({ error: 'Registration for this event has closed' });
  }

  // Count real registrations from database
  const { count: realEnrolledCount } = await supabase
    .from('event_registrations')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId);

  const currentEnrolled = typeof realEnrolledCount === 'number' ? realEnrolledCount : 0;
  const maxCapacity = Number(ev.total) || 50;

  if (currentEnrolled >= maxCapacity) {
    return res.status(400).json({ error: 'Event is fully booked' });
  }

  const { error: regErr } = await supabase.from('event_registrations').insert({ event_id: eventId, user_id: req.user.id });
  if (regErr) {
    const isDuplicate = regErr.code === '23505';
    return res.status(isDuplicate ? 409 : 500).json({
      error: isDuplicate ? 'Already registered for this event' : regErr.message,
    });
  }

  const newCount = currentEnrolled + 1;
  await supabase.from('events').update({ enrolled: newCount }).eq('id', eventId);

  // Extract attendee info from submission body or authenticated user
  const { name, email, phone, institution, position } = req.body || {};
  const attendee = {
    name: (name && name.trim()) || req.user.name,
    email: (email && email.trim()) || req.user.email,
    role: req.user.role || 'GUEST',
    institution: (institution && institution.trim()) || req.user.institution || '',
    position: (position && position.trim()) || req.user.campus || '',
    phone: (phone && phone.trim()) || req.user.phone || '',
  };

  // Send confirmation email with QR code and admission details
  let emailSent = false;
  try {
    const info = await sendEventRegistrationEmail(attendee, ev);
    emailSent = !!info;
  } catch (err) {
    console.warn('[mailer] Registration email notification error:', err.message);
  }

  res.json({ message: 'Registration successful', eventId, enrolled: newCount, total: maxCapacity, emailSent, attendeeEmail: attendee.email });
});

// DELETE /api/events/:id/register — cancel registration
router.delete('/:id/register', verifyToken, async (req, res) => {
  const eventId = Number(req.params.id);
  const { data: ev } = await supabase.from('events')
    .select('id,enrolled,total,title,date,venue,organizer,category,description,start_time,end_time')
    .eq('id', eventId)
    .single();
  if (!ev) return res.status(404).json({ error: 'Event not found' });

  // Check registration exists first — Supabase DELETE silently succeeds with 0 rows
  const { data: existing } = await supabase.from('event_registrations')
    .select('id').eq('event_id', eventId).eq('user_id', req.user.id).single();
  if (!existing) return res.status(400).json({ error: 'Not registered for this event' });

  const { error } = await supabase.from('event_registrations')
    .delete().eq('event_id', eventId).eq('user_id', req.user.id);
  if (error) return res.status(500).json({ error: error.message });

  // Sync count with actual event_registrations
  const { count: realCount } = await supabase
    .from('event_registrations')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId);

  const newCount = typeof realCount === 'number' ? realCount : 0;
  await supabase.from('events').update({ enrolled: newCount }).eq('id', eventId);

  // Send cancellation email
  let cancellationSent = false;
  try {
    const info = await sendEventCancellationEmail(req.user, ev);
    cancellationSent = !!info;
  } catch (err) {
    console.warn('[mailer] Cancellation email notification error:', err.message);
  }

  res.json({ message: 'Registration cancelled', enrolled: newCount, cancellationSent });
});

// POST /api/events/:id/resend-pass — resend pass to attendee
router.post('/:id/resend-pass', verifyToken, async (req, res) => {
  const eventId = Number(req.params.id);
  const { data: ev } = await supabase.from('events')
    .select('id,enrolled,total,title,date,venue,organizer,category,description,start_time,end_time')
    .eq('id', eventId)
    .single();
  if (!ev) return res.status(404).json({ error: 'Event not found' });

  const { data: existing } = await supabase.from('event_registrations')
    .select('id').eq('event_id', eventId).eq('user_id', req.user.id).single();
  if (!existing) return res.status(400).json({ error: 'You are not registered for this event' });

  const { name, email, phone, institution, position } = req.body || {};
  const attendee = {
    name: (name && name.trim()) || req.user.name,
    email: (email && email.trim()) || req.user.email,
    role: req.user.role || 'GUEST',
    institution: (institution && institution.trim()) || req.user.institution || '',
    position: (position && position.trim()) || req.user.campus || '',
    phone: (phone && phone.trim()) || req.user.phone || '',
  };

  try {
    await sendEventRegistrationEmail(attendee, ev);
    res.json({ message: `Pass resent successfully to ${attendee.email}`, email: attendee.email });
  } catch (err) {
    console.error('[mailer] Resend pass error:', err.message);
    res.status(500).json({ error: 'Failed to send email pass: ' + err.message });
  }
});

// GET /api/events/:id/registrations — list registrations (ADMIN only)
router.get('/:id/registrations', verifyToken, requireRole('ADMIN'), async (req, res) => {
  const eventId = Number(req.params.id);
  const { data, error } = await supabase.from('event_registrations')
    .select('id, created_at, attended, user_id, users(name, email, institution, role, avatar_url)')
    .eq('event_id', eventId)
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// POST /api/events/:id/attend/:userId — mark attendance (ADMIN only)
router.post('/:id/attend/:userId', verifyToken, requireRole('ADMIN'), async (req, res) => {
  const eventId = Number(req.params.id);
  const userId = isNaN(Number(req.params.userId)) ? req.params.userId : Number(req.params.userId);
  const { attended = true } = req.body;

  const { data, error } = await supabase.from('event_registrations')
    .update({ attended: Boolean(attended) })
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .select()
    .single();

  if (error) return res.status(404).json({ error: 'Registration not found' });
  res.json({ message: 'Attendance updated', attended: data.attended });
});

// POST /api/events/:id/attend-self — member marks own attendance
router.post('/:id/attend-self', verifyToken, async (req, res) => {
  const eventId = Number(req.params.id);

  const { data, error } = await supabase.from('event_registrations')
    .update({ attended: true })
    .eq('event_id', eventId)
    .eq('user_id', req.user.id)
    .select()
    .single();

  if (error) return res.status(404).json({ error: 'You are not registered for this event' });
  res.json({ message: 'Attendance marked', attended: data.attended });
});

module.exports = router;
