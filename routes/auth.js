const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDb } = require('../database');
const { auth } = require('../middleware/auth');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'bloom_secret';
const AVATAR_BG = ['#e06c75','#61afef','#98c379','#e5c07b','#c678dd','#56b6c2','#d19a66','#be5046'];

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const { username, email, password, bio } = req.body;
  if (!username || !email || !password)
    return res.status(400).json({ error: 'Username, email and password are required' });
  if (username.length < 3 || username.length > 30)
    return res.status(400).json({ error: 'Username must be 3–30 characters' });
  if (!/^[a-zA-Z0-9_]+$/.test(username))
    return res.status(400).json({ error: 'Username may only contain letters, numbers, and underscores' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const db = getDb();
  try {
    const exists = db.prepare('SELECT id FROM users WHERE email=? OR username=?').get(email.toLowerCase(), username);
    if (exists) return res.status(409).json({ error: 'Username or email already taken' });

    const hash = await bcrypt.hash(password, 10);
    const bg = AVATAR_BG[Math.floor(Math.random() * AVATAR_BG.length)];
    const r = db.prepare(
      'INSERT INTO users (username,email,password,bio,avatar_bg) VALUES (?,?,?,?,?)'
    ).run(username, email.toLowerCase(), hash, bio || '', bg);

    const user = db.prepare('SELECT id,username,email,bio,avatar_bg,created_at FROM users WHERE id=?').get(r.lastInsertRowid);
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Server error during registration' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: 'Email and password are required' });

  const db = getDb();
  try {
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
    if (!user) return res.status(401).json({ error: 'Invalid email or password' });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Invalid email or password' });

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
    const { password: _, ...safe } = user;
    res.json({ token, user: safe });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error during login' });
  }
});

// GET /api/auth/me
router.get('/me', auth, (req, res) => {
  const db = getDb();
  const user = db.prepare('SELECT id,username,email,bio,avatar_bg,role,created_at FROM users WHERE id=?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

// PUT /api/auth/profile
router.put('/profile', auth, async (req, res) => {
  const { bio, currentPassword, newPassword } = req.body;
  const db = getDb();
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    let updateQuery = 'UPDATE users SET bio=?, updated_at=datetime(\'now\') WHERE id=?';
    let params = [bio !== undefined ? bio : user.bio, user.id];

    if (newPassword) {
      if (!currentPassword) return res.status(400).json({ error: 'Current password required to set a new one' });
      const valid = await bcrypt.compare(currentPassword, user.password);
      if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });
      if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
      const hash = await bcrypt.hash(newPassword, 10);
      updateQuery = 'UPDATE users SET bio=?, password=?, updated_at=datetime(\'now\') WHERE id=?';
      params = [bio !== undefined ? bio : user.bio, hash, user.id];
    }

    db.prepare(updateQuery).run(...params);
    const updated = db.prepare('SELECT id,username,email,bio,avatar_bg,role,created_at FROM users WHERE id=?').get(user.id);
    res.json(updated);
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

module.exports = router;
