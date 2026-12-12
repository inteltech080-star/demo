require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!process.env.MONGO_URI || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !JWT_SECRET) {
  console.error('Missing .env values. Check MONGO_URI, ADMIN_EMAIL, ADMIN_PASSWORD and JWT_SECRET.');
  process.exit(1);
}

const allowedOrigins = (process.env.FRONTEND_ORIGIN || '').split(',').map(x => x.trim()).filter(Boolean);
app.use(cors({ origin(origin, callback) {
  if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) return callback(null, true);
  return callback(new Error('Origin not allowed by CORS'));
}}));
app.use(express.json({ limit: '20kb' }));

const appointmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 70 },
  phone: { type: String, required: true, match: /^\d{10}$/ },
  email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
  age: { type: Number, min: 0, max: 120, default: null },
  gender: { type: String, enum: ['', 'Female', 'Male', 'Other', 'Prefer not to say'], default: '' },
  date: { type: String, required: true },
  time: { type: String, required: true },
  reason: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['Pending', 'Confirmed', 'Completed', 'Cancelled'], default: 'Pending' },
  fee: { type: Number, min: 0, default: 500 },
  payment: { type: String, enum: ['Paid', 'Unpaid', 'Refunded'], default: 'Unpaid' },
  created: { type: Date, default: Date.now },
  source: { type: String, default: 'Website' }
});
const Appointment = mongoose.model('Appointment', appointmentSchema);

const settingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'clinic' },
  clinicOpen: { type: Boolean, default: true },
  fee: { type: Number, min: 0, default: 500 },
  clinicPhone: { type: String, default: '' },
  clinicAddress: { type: String, default: 'Add your clinic address' }
}, { timestamps: true });
const Settings = mongoose.model('Settings', settingsSchema);

const visitSchema = new mongoose.Schema({ date: { type: String, required: true }, count: { type: Number, default: 0 } });
const Visit = mongoose.model('Visit', visitSchema);

const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const auth = (req, res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ success: false, message: 'Please login first.' });
  try { req.admin = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ success: false, message: 'Session expired. Please login again.' }); }
};
const safeSettings = s => ({ clinicOpen: s.clinicOpen, fee: s.fee, clinicPhone: s.clinicPhone, clinicAddress: s.clinicAddress });

app.get('/', (req, res) => res.send('CarePoint Clinic API is running'));
app.get('/api/health', (req, res) => res.json({ success: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));

app.get('/api/settings', asyncHandler(async (req, res) => {
  const s = await Settings.findOneAndUpdate({ key: 'clinic' }, { $setOnInsert: { key: 'clinic' } }, { new: true, upsert: true, setDefaultsOnInsert: true });
  res.json({ success: true, data: safeSettings(s) });
}));

app.post('/api/appointments', asyncHandler(async (req, res) => {
  const { name, phone, email = '', age, gender = '', date, time, reason = '' } = req.body || {};
  if (!name || !/^\d{10}$/.test(String(phone || '')) || !date || !time) return res.status(400).json({ success: false, message: 'Name, valid 10-digit phone, date and time are required.' });
  if (date < new Date().toISOString().slice(0, 10)) return res.status(400).json({ success: false, message: 'Please choose today or a future date.' });
  const settings = await Settings.findOne({ key: 'clinic' }) || { fee: 500 };
  const existing = await Appointment.findOne({ date, time, status: { $ne: 'Cancelled' } });
  if (existing) return res.status(409).json({ success: false, message: 'This time slot has already been requested. Please choose another time.' });
  const appointment = await Appointment.create({ name, phone, email, age: age === '' || age == null ? null : Number(age), gender, date, time, reason, fee: Number(settings.fee) || 0 });
  res.status(201).json({ success: true, message: 'Appointment request submitted.', data: appointment });
}));

app.post('/api/visits', asyncHandler(async (req, res) => {
  const date = new Date().toISOString().slice(0, 10);
  await Visit.findOneAndUpdate({ date }, { $inc: { count: 1 }, $setOnInsert: { date } }, { upsert: true, new: true });
  res.json({ success: true });
}));

app.post('/api/admin/login', asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (email !== String(process.env.ADMIN_EMAIL).trim().toLowerCase() || password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ success: false, message: 'Incorrect email or password.' });
  }
  const token = jwt.sign({ email, role: 'admin' }, JWT_SECRET, { expiresIn: '8h' });
  res.json({ success: true, token, email });
}));

app.get('/api/appointments', auth, asyncHandler(async (req, res) => {
  const data = await Appointment.find().sort({ created: -1 }).lean();
  res.json({ success: true, count: data.length, data });
}));
app.patch('/api/appointments/:id', auth, asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.status !== undefined) {
    if (!['Pending', 'Confirmed', 'Completed', 'Cancelled'].includes(req.body.status)) return res.status(400).json({ success: false, message: 'Invalid appointment status.' });
    updates.status = req.body.status;
  }
  if (req.body.payment !== undefined) {
    if (!['Paid', 'Unpaid', 'Refunded'].includes(req.body.payment)) return res.status(400).json({ success: false, message: 'Invalid payment status.' });
    updates.payment = req.body.payment;
  }
  if (req.body.fee !== undefined) {
    const fee = Number(req.body.fee);
    if (!Number.isFinite(fee) || fee < 0) return res.status(400).json({ success: false, message: 'Invalid fee.' });
    updates.fee = fee;
  }
  const data = await Appointment.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true, runValidators: true });
  if (!data) return res.status(404).json({ success: false, message: 'Appointment not found.' });
  res.json({ success: true, data });
}));
app.delete('/api/appointments/:id', auth, asyncHandler(async (req, res) => {
  const data = await Appointment.findByIdAndDelete(req.params.id);
  if (!data) return res.status(404).json({ success: false, message: 'Appointment not found.' });
  res.json({ success: true, message: 'Appointment deleted.' });
}));
app.patch('/api/settings', auth, asyncHandler(async (req, res) => {
  const updates = {};
  if (typeof req.body.clinicOpen === 'boolean') updates.clinicOpen = req.body.clinicOpen;
  if (req.body.fee !== undefined) {
    const fee = Number(req.body.fee);
    if (!Number.isFinite(fee) || fee < 0) return res.status(400).json({ success: false, message: 'Invalid consultation fee.' });
    updates.fee = fee;
  }
  if (req.body.clinicPhone !== undefined) updates.clinicPhone = String(req.body.clinicPhone).slice(0, 30);
  if (req.body.clinicAddress !== undefined) updates.clinicAddress = String(req.body.clinicAddress).slice(0, 180);
  const s = await Settings.findOneAndUpdate({ key: 'clinic' }, { $set: updates, $setOnInsert: { key: 'clinic' } }, { new: true, upsert: true, runValidators: true });
  res.json({ success: true, data: safeSettings(s) });
}));
app.get('/api/admin/visits', auth, asyncHandler(async (req, res) => {
  const month = String(req.query.month || new Date().toISOString().slice(0, 7));
  const rows = await Visit.find({ date: { $regex: `^${month}` } }).lean();
  res.json({ success: true, count: rows.reduce((sum, x) => sum + x.count, 0) });
}));
app.delete('/api/admin/data', auth, asyncHandler(async (req, res) => {
  await Appointment.deleteMany({});
  await Visit.deleteMany({});
  res.json({ success: true, message: 'Appointments and visit counts cleared.' });
}));

app.use((err, req, res, next) => {
  console.error(err);
  if (err.name === 'ValidationError') return res.status(400).json({ success: false, message: 'Please check the submitted information.' });
  if (err.name === 'CastError') return res.status(400).json({ success: false, message: 'Invalid record ID.' });
  res.status(500).json({ success: false, message: 'Server error. Please try again.' });
});

mongoose.connect(process.env.MONGO_URI)
  .then(() => app.listen(PORT, () => console.log(`CarePoint API running on http://localhost:${PORT}`)))
  .catch(err => { console.error('MongoDB connection failed:', err.message); process.exit(1); });
