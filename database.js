process.emitWarning = () => {};
const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const DB_PATH = path.join(__dirname, 'bloom.db');
let db;

function getDb() {
  if (!db) {
    db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA synchronous = NORMAL');
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      username    TEXT    UNIQUE NOT NULL,
      email       TEXT    UNIQUE NOT NULL,
      password    TEXT    NOT NULL,
      bio         TEXT    DEFAULT '',
      avatar_url  TEXT    DEFAULT '',
      avatar_bg   TEXT    DEFAULT '#4f7c8a',
      role        TEXT    DEFAULT 'user',
      created_at  TEXT    DEFAULT (datetime('now')),
      updated_at  TEXT    DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS posts (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      title        TEXT    NOT NULL,
      slug         TEXT    UNIQUE NOT NULL,
      content      TEXT    NOT NULL,
      excerpt      TEXT    NOT NULL,
      cover_color  TEXT    DEFAULT '#4f7c8a',
      cover_emoji  TEXT    DEFAULT '📝',
      tags         TEXT    DEFAULT '[]',
      author_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      published    INTEGER DEFAULT 1,
      views        INTEGER DEFAULT 0,
      read_time    INTEGER DEFAULT 3,
      created_at   TEXT    DEFAULT (datetime('now')),
      updated_at   TEXT    DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS comments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      content    TEXT    NOT NULL,
      post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT    DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS likes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT    DEFAULT (datetime('now')),
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT    DEFAULT (datetime('now')),
      UNIQUE(post_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_posts_author   ON posts(author_id);
    CREATE INDEX IF NOT EXISTS idx_posts_slug     ON posts(slug);
    CREATE INDEX IF NOT EXISTS idx_comments_post  ON comments(post_id);
    CREATE INDEX IF NOT EXISTS idx_likes_post     ON likes(post_id);
    CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id);
  `);

  const count = db.prepare('SELECT COUNT(*) as c FROM users').get();
  if (count.c === 0) seed();
}

function seed() {
  const bcrypt = require('bcryptjs');
  const hash = bcrypt.hashSync('demo1234', 10);

  const addUser = db.prepare(
    'INSERT INTO users (username,email,password,bio,avatar_bg) VALUES (?,?,?,?,?)'
  );
  const u1 = addUser.run('maya',  'maya@bloom.com',  hash, 'Product designer exploring ideas at the intersection of creativity and code. ✨', '#e06c75');
  const u2 = addUser.run('liam',  'liam@bloom.com',  hash, 'Full-stack engineer. I write about web, architecture, and developer productivity. 🛠️', '#61afef');
  const u3 = addUser.run('priya', 'priya@bloom.com', hash, 'Data scientist & ML researcher. Turning numbers into stories. 📊', '#98c379');

  const addPost = db.prepare(
    'INSERT INTO posts (title,slug,content,excerpt,cover_color,cover_emoji,tags,author_id,views,read_time) VALUES (?,?,?,?,?,?,?,?,?,?)'
  );
  const addComment = db.prepare('INSERT INTO comments (content,post_id,author_id) VALUES (?,?,?)');
  const addLike    = db.prepare('INSERT OR IGNORE INTO likes (post_id,user_id) VALUES (?,?)');

  const posts = [
    {
      title: 'The Psychology of Beautiful Interfaces',
      slug: 'psychology-of-beautiful-interfaces',
      excerpt: 'Why do some apps feel like a breath of fresh air while others feel like work? The answer lies in psychology, not pixels.',
      cover_color: '#fbc2eb',
      cover_emoji: '🎨',
      tags: '["Design","UX","Psychology"]',
      author: u1.lastInsertRowid,
      views: 3420, read_time: 6,
      content: `# The Psychology of Beautiful Interfaces

We've all experienced it — opening an app that just *feels* right. The colors, the spacing, the way elements respond to our touch. But what separates a beautiful interface from a merely functional one?

## The Role of Aesthetic Usability Effect

Research consistently shows that users perceive attractive interfaces as more usable, even when they aren't. This phenomenon — known as the Aesthetic Usability Effect — means that beauty literally makes products feel better to use.

> "Design is not just what it looks like and feels like. Design is how it works." — Steve Jobs

## Whitespace Is Not Empty Space

One of the most misunderstood principles in design is whitespace. Beginners fill every pixel. Experts understand that breathing room creates hierarchy, focus, and calm.

Consider the difference between a cluttered market stall and a boutique store. The boutique uses space to signal quality and to guide your attention.

## Color and Emotion

Colors carry emotional weight that transcends culture in some ways and is deeply cultural in others:

- **Soft greens and blues** evoke calm, trust, and nature
- **Warm oranges and yellows** create energy, optimism, friendliness
- **Purples and indigos** suggest creativity, wisdom, luxury
- **Reds** command attention, urgency, passion

The most successful apps use color intentionally — not decoratively.

## Motion as Communication

Animations should never be gratuitous. The best motion design communicates state changes, creates spatial awareness, and adds personality. When a button bounces on press, it confirms your action. When a card slides in from the right, it tells you where you came from.

## Conclusion

Beautiful interfaces aren't born from luck or talent alone. They're the result of understanding human psychology, being intentional with every decision, and having the patience to refine until nothing can be removed.`
    },
    {
      title: 'Building a REST API That Scales',
      slug: 'building-rest-api-that-scales',
      excerpt: 'From zero to production: the patterns, principles, and hard lessons I learned building APIs that handle millions of requests.',
      cover_color: '#a1c4fd',
      cover_emoji: '⚡',
      tags: '["Backend","API","Node.js"]',
      author: u2.lastInsertRowid,
      views: 2891, read_time: 8,
      content: `# Building a REST API That Scales

I've built APIs that crumbled under load, and I've built APIs that hummed along at millions of requests per day. The difference wasn't raw talent — it was knowing the right patterns.

## Start With the Contract

Before writing a single line of code, define your API contract. What resources exist? What operations are supported? What does success look like? What does failure look like?

A well-designed contract saves weeks of refactoring later.

## The Database Is Usually the Bottleneck

Nine times out of ten, when an API is slow, the database is the culprit. The fixes are usually simple:

1. **Index your queries** — Check your query plans. Add indexes on columns you filter by.
2. **Avoid N+1 queries** — Use joins or batch loading instead of querying in loops.
3. **Connection pooling** — Don't open a new database connection per request.

## Rate Limiting From Day One

Don't wait until you're being abused to add rate limiting. Implement it from the start.

\`\`\`javascript
const rateLimit = require('express-rate-limit');
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100
});
app.use('/api/', limiter);
\`\`\`

## Structured Error Responses

Every error should have a machine-readable code, a human-readable message, and optional field-level details.

\`\`\`json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be processed.",
    "fields": {
      "email": "Must be a valid email address"
    }
  }
}
\`\`\`

## Cache Aggressively

If data doesn't change often, cache it. Redis is great, but even in-memory caching with a short TTL can dramatically reduce database load.

## Conclusion

Building APIs that scale is less about clever tricks and more about discipline — clear contracts, efficient queries, meaningful errors, and sensible defaults.`
    },
    {
      title: 'Machine Learning Explained Simply',
      slug: 'machine-learning-explained-simply',
      excerpt: 'Strip away the jargon and you\'ll find that machine learning is just pattern recognition at scale. Here\'s the intuition you need.',
      cover_color: '#d4fc79',
      cover_emoji: '🤖',
      tags: '["ML","AI","Data Science"]',
      author: u3.lastInsertRowid,
      views: 4102, read_time: 7,
      content: `# Machine Learning Explained Simply

Machine learning has a reputation for being impossibly complex. But strip away the math notation and the jargon, and you'll find something remarkably intuitive.

## The Core Idea

A machine learning model is just a function that maps inputs to outputs. You train it by showing it examples of inputs paired with the correct outputs, and it adjusts itself to get better at predicting.

That's it. Everything else — neural networks, gradient descent, transformers — is about making this process work better, faster, or at larger scale.

## Learning by Example

Imagine teaching a child to recognize cats. You don't give them a rulebook. You show them thousands of photos and say "cat" or "not cat." Eventually, they build an internal model of what "cat" means.

Machine learning works the same way. The model sees thousands of labeled examples and learns to extract the features that distinguish one class from another.

## The Three Types of Learning

**Supervised Learning**: The training data includes correct answers. Most common. Used for classification and regression.

**Unsupervised Learning**: No labels. The model finds structure in raw data. Used for clustering and compression.

**Reinforcement Learning**: The model learns by trial and error, receiving rewards for good actions. Used in games and robotics.

## Why Deep Learning Changed Everything

Deep learning — using neural networks with many layers — discovered that you don't need to engineer features by hand. The network learns what features matter directly from raw data.

This is why image recognition suddenly worked in 2012. Not because computers got smarter, but because we gave them enough data and compute to learn features automatically.

## What It Still Can't Do

ML is phenomenal at pattern matching in domains with lots of data. It struggles with:
- Reasoning about novel situations
- Understanding causality
- Operating with very little data
- Explaining its decisions

## Getting Started

The best way to understand ML is to build something. Start with scikit-learn in Python, a simple dataset, and a clear prediction task. Intuition follows experimentation.`
    },
    {
      title: 'The Art of Deep Work in a Distracted World',
      slug: 'art-of-deep-work-distracted-world',
      excerpt: 'In a world of constant notifications, the ability to focus deeply has become both rare and extraordinarily valuable.',
      cover_color: '#ffecd2',
      cover_emoji: '🌿',
      tags: '["Productivity","Focus","Mindset"]',
      author: u1.lastInsertRowid,
      views: 5230, read_time: 5,
      content: `# The Art of Deep Work in a Distracted World

Cal Newport calls it "deep work" — the ability to focus without distraction on cognitively demanding tasks. In an age of Slack, Twitter, and infinite scroll, it's becoming the rarest and most valuable skill in the knowledge economy.

## Why Deep Work Is Dying

The open office plan. The always-on culture. The expectation of instant replies. These trends are hostile to sustained concentration.

Research by Gloria Mark at UC Irvine found it takes an average of 23 minutes to fully regain focus after an interruption. If you're interrupted every 10 minutes, you never reach the deep concentration needed for creative or complex work.

## Creating the Conditions for Focus

You can't think your way into better focus. You have to engineer the environment.

**Time blocking**: Schedule focus sessions like you would meetings. Protect them fiercely.

**Ritual**: A consistent pre-work ritual signals to your brain that it's time to focus. Coffee, a short walk, a specific playlist — the content matters less than the consistency.

**Remove triggers**: Turn off notifications. Close tabs. Use a separate browser profile for work. Make distraction require friction.

## The Depth Spectrum

Not all work is created equal. Shallow work — emails, meetings, administrative tasks — can be done distracted. Deep work — writing, coding, designing, analyzing — cannot.

Identify which of your tasks are truly deep. Then protect time for them.

## The Paradox of Less

Counterintuitively, working fewer hours with full focus often produces more than working more hours while distracted.

A four-hour deep work session can accomplish more than a full distracted day.

## Start Small

Don't try to overhaul everything at once. Start with 90 minutes of protected focus each morning. No phone. No email. Just you and the work.

Do this consistently for two weeks. Notice the difference.`
    }
  ];

  for (const p of posts) {
    const r = addPost.run(p.title, p.slug, p.content, p.excerpt, p.cover_color, p.cover_emoji, p.tags, p.author, p.views, p.read_time);
    const pid = r.lastInsertRowid;
    addComment.run('This is exactly what I needed to read today. Bookmarking this! 🙌', pid, u2.lastInsertRowid);
    addComment.run('Really well written. Would love a follow-up post on this topic.', pid, u3.lastInsertRowid);
    addComment.run('Shared this with my entire team. Great perspective.', pid, u1.lastInsertRowid);
    try { addLike.run(pid, u2.lastInsertRowid); } catch(_) {}
    try { addLike.run(pid, u3.lastInsertRowid); } catch(_) {}
    try { addLike.run(pid, u1.lastInsertRowid); } catch(_) {}
  }

  console.log('✅ Demo data seeded successfully');
}

module.exports = { getDb };
