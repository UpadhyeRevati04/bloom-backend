const express = require('express');
const slugify = require('slugify');
const { getDb } = require('../database');
const { auth, optionalAuth } = require('../middleware/auth');

const router = express.Router();

const COVER_COLORS = ['#fbc2eb','#a1c4fd','#d4fc79','#ffecd2','#c2ffd8','#96fbc4','#f093fb','#89f7fe'];

function makeSlug(title) {
  return slugify(title, { lower: true, strict: true }) + '-' + Date.now().toString(36);
}

function enrich(post, userId, db) {
  post.liked      = userId ? !!db.prepare('SELECT 1 FROM likes WHERE post_id=? AND user_id=?').get(post.id, userId) : false;
  post.bookmarked = userId ? !!db.prepare('SELECT 1 FROM bookmarks WHERE post_id=? AND user_id=?').get(post.id, userId) : false;
  try { post.tags = JSON.parse(post.tags || '[]'); } catch { post.tags = []; }
  return post;
}

// GET /api/posts
router.get('/', optionalAuth, (req, res) => {
  const db = getDb();
  const { q, tag, author, page = 1, limit = 12 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const uid = req.user?.id;

  let where = 'WHERE p.published=1';
  const params = [];

  if (q) { where += ' AND (p.title LIKE ? OR p.excerpt LIKE ? OR p.content LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (tag) { where += ' AND p.tags LIKE ?'; params.push(`%"${tag}"%`); }
  if (author) { where += ' AND u.username=?'; params.push(author); }

  const total = db.prepare(`SELECT COUNT(*) as c FROM posts p JOIN users u ON p.author_id=u.id ${where}`).get(...params);

  const posts = db.prepare(`
    SELECT p.*,
           u.username  AS author_name,
           u.avatar_bg AS author_bg,
           u.bio       AS author_bio,
           (SELECT COUNT(*) FROM comments WHERE post_id=p.id) AS comment_count,
           (SELECT COUNT(*) FROM likes    WHERE post_id=p.id) AS like_count,
           (SELECT COUNT(*) FROM bookmarks WHERE post_id=p.id) AS bookmark_count
    FROM posts p JOIN users u ON p.author_id=u.id
    ${where}
    ORDER BY p.created_at DESC LIMIT ? OFFSET ?
  `).all(...params, parseInt(limit), offset);

  res.json({ posts: posts.map(p => enrich(p, uid, db)), total: total.c, page: parseInt(page), pages: Math.ceil(total.c / parseInt(limit)) });
});

// GET /api/posts/:slug
router.get('/:slug', optionalAuth, (req, res) => {
  const db = getDb();
  const uid = req.user?.id;
  const row = db.prepare('SELECT id FROM posts WHERE slug=? AND published=1').get(req.params.slug);
  if (!row) return res.status(404).json({ error: 'Post not found' });

  db.prepare('UPDATE posts SET views=views+1 WHERE id=?').run(row.id);

  const post = db.prepare(`
    SELECT p.*,
           u.username  AS author_name,
           u.avatar_bg AS author_bg,
           u.bio       AS author_bio,
           (SELECT COUNT(*) FROM comments WHERE post_id=p.id) AS comment_count,
           (SELECT COUNT(*) FROM likes    WHERE post_id=p.id) AS like_count,
           (SELECT COUNT(*) FROM bookmarks WHERE post_id=p.id) AS bookmark_count
    FROM posts p JOIN users u ON p.author_id=u.id
    WHERE p.id=?
  `).get(row.id);

  res.json(enrich(post, uid, db));
});

// POST /api/posts
router.post('/', auth, (req, res) => {
  const { title, content, excerpt, cover_color, cover_emoji, tags } = req.body;
  if (!title?.trim() || !content?.trim() || !excerpt?.trim())
    return res.status(400).json({ error: 'Title, content and excerpt are required' });
  if (title.trim().length < 5)  return res.status(400).json({ error: 'Title must be at least 5 characters' });
  if (excerpt.trim().length > 400) return res.status(400).json({ error: 'Excerpt must be under 400 characters' });

  const db = getDb();
  const slug  = makeSlug(title.trim());
  const color = cover_color || COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)];
  const emoji = cover_emoji || '📝';
  const tagsJson = JSON.stringify(Array.isArray(tags) ? tags.slice(0,5) : []);
  const words = content.trim().split(/\s+/).length;
  const readTime = Math.max(1, Math.round(words / 200));

  try {
    const r = db.prepare(
      'INSERT INTO posts (title,slug,content,excerpt,cover_color,cover_emoji,tags,author_id,read_time) VALUES (?,?,?,?,?,?,?,?,?)'
    ).run(title.trim(), slug, content.trim(), excerpt.trim(), color, emoji, tagsJson, req.user.id, readTime);

    const post = db.prepare(`
      SELECT p.*, u.username AS author_name, u.avatar_bg AS author_bg, u.bio AS author_bio,
             0 AS comment_count, 0 AS like_count, 0 AS bookmark_count
      FROM posts p JOIN users u ON p.author_id=u.id WHERE p.id=?
    `).get(r.lastInsertRowid);
    res.status(201).json(enrich(post, req.user.id, db));
  } catch (err) {
    console.error('Create post error:', err);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

// PUT /api/posts/:id
router.put('/:id', auth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.author_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });

  const { title, content, excerpt, cover_color, cover_emoji, tags } = req.body;
  if (title && title.trim().length < 5) return res.status(400).json({ error: 'Title must be at least 5 characters' });

  const tagsJson = tags ? JSON.stringify(Array.isArray(tags) ? tags.slice(0,5) : []) : post.tags;
  const newContent = content?.trim() || post.content;
  const readTime = Math.max(1, Math.round(newContent.split(/\s+/).length / 200));

  try {
    db.prepare(`UPDATE posts SET
      title=?, content=?, excerpt=?, cover_color=?, cover_emoji=?, tags=?,
      read_time=?, updated_at=datetime('now') WHERE id=?`
    ).run(
      title?.trim() || post.title,
      newContent,
      excerpt?.trim() || post.excerpt,
      cover_color || post.cover_color,
      cover_emoji || post.cover_emoji,
      tagsJson,
      readTime, post.id
    );

    const updated = db.prepare(`
      SELECT p.*, u.username AS author_name, u.avatar_bg AS author_bg, u.bio AS author_bio,
             (SELECT COUNT(*) FROM comments WHERE post_id=p.id) AS comment_count,
             (SELECT COUNT(*) FROM likes WHERE post_id=p.id) AS like_count,
             (SELECT COUNT(*) FROM bookmarks WHERE post_id=p.id) AS bookmark_count
      FROM posts p JOIN users u ON p.author_id=u.id WHERE p.id=?
    `).get(post.id);
    res.json(enrich(updated, req.user.id, db));
  } catch (err) {
    console.error('Update post error:', err);
    res.status(500).json({ error: 'Failed to update post' });
  }
});

// DELETE /api/posts/:id
router.delete('/:id', auth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.author_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  db.prepare('DELETE FROM posts WHERE id=?').run(post.id);
  res.json({ message: 'Post deleted successfully' });
});

// POST /api/posts/:id/like  (toggle)
router.post('/:id/like', auth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT id FROM posts WHERE id=?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const existing = db.prepare('SELECT id FROM likes WHERE post_id=? AND user_id=?').get(post.id, req.user.id);
  if (existing) {
    db.prepare('DELETE FROM likes WHERE post_id=? AND user_id=?').run(post.id, req.user.id);
  } else {
    db.prepare('INSERT INTO likes (post_id,user_id) VALUES (?,?)').run(post.id, req.user.id);
  }
  const count = db.prepare('SELECT COUNT(*) as c FROM likes WHERE post_id=?').get(post.id);
  res.json({ liked: !existing, like_count: count.c });
});

// POST /api/posts/:id/bookmark  (toggle)
router.post('/:id/bookmark', auth, (req, res) => {
  const db = getDb();
  const post = db.prepare('SELECT id FROM posts WHERE id=?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const existing = db.prepare('SELECT id FROM bookmarks WHERE post_id=? AND user_id=?').get(post.id, req.user.id);
  if (existing) {
    db.prepare('DELETE FROM bookmarks WHERE post_id=? AND user_id=?').run(post.id, req.user.id);
  } else {
    db.prepare('INSERT INTO bookmarks (post_id,user_id) VALUES (?,?)').run(post.id, req.user.id);
  }
  res.json({ bookmarked: !existing });
});

// GET /api/posts/:id/comments
router.get('/:id/comments', (req, res) => {
  const db = getDb();
  const comments = db.prepare(`
    SELECT c.*, u.username AS author_name, u.avatar_bg AS author_bg
    FROM comments c JOIN users u ON c.author_id=u.id
    WHERE c.post_id=? ORDER BY c.created_at ASC
  `).all(req.params.id);
  res.json(comments);
});

// POST /api/posts/:id/comments
router.post('/:id/comments', auth, (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Comment cannot be empty' });
  if (content.trim().length > 1000) return res.status(400).json({ error: 'Comment too long (max 1000 chars)' });

  const db = getDb();
  const post = db.prepare('SELECT id FROM posts WHERE id=?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  try {
    const r = db.prepare('INSERT INTO comments (content,post_id,author_id) VALUES (?,?,?)').run(content.trim(), post.id, req.user.id);
    const comment = db.prepare(`
      SELECT c.*, u.username AS author_name, u.avatar_bg AS author_bg
      FROM comments c JOIN users u ON c.author_id=u.id WHERE c.id=?
    `).get(r.lastInsertRowid);
    res.status(201).json(comment);
  } catch (err) {
    console.error('Comment error:', err);
    res.status(500).json({ error: 'Failed to post comment' });
  }
});

// DELETE /api/posts/:postId/comments/:commentId
router.delete('/:postId/comments/:commentId', auth, (req, res) => {
  const db = getDb();
  const comment = db.prepare('SELECT * FROM comments WHERE id=? AND post_id=?').get(req.params.commentId, req.params.postId);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.author_id !== req.user.id) return res.status(403).json({ error: 'Not authorized' });
  db.prepare('DELETE FROM comments WHERE id=?').run(comment.id);
  res.json({ message: 'Comment deleted' });
});

// GET /api/posts/user/bookmarks
router.get('/user/bookmarks', auth, (req, res) => {
  const db = getDb();
  const posts = db.prepare(`
    SELECT p.*, u.username AS author_name, u.avatar_bg AS author_bg, u.bio AS author_bio,
           (SELECT COUNT(*) FROM comments WHERE post_id=p.id) AS comment_count,
           (SELECT COUNT(*) FROM likes WHERE post_id=p.id) AS like_count,
           (SELECT COUNT(*) FROM bookmarks WHERE post_id=p.id) AS bookmark_count
    FROM bookmarks b
    JOIN posts p ON b.post_id=p.id
    JOIN users u ON p.author_id=u.id
    WHERE b.user_id=? ORDER BY b.created_at DESC
  `).all(req.user.id);
  res.json(posts.map(p => enrich(p, req.user.id, db)));
});

module.exports = router;
