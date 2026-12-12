const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());

// Database (JSON file)
const dbPath = path.join(__dirname, 'study.json');

const db = {
  users: {},
  timers: {}
};

// Load database
function loadDB() {
  try {
    if (fs.existsSync(dbPath)) {
      const data = fs.readFileSync(dbPath, 'utf-8');
      const loaded = JSON.parse(data);
      db.users = loaded.users || {};
      db.timers = loaded.timers || {};
    }
  } catch (e) {
    console.log('Database file not found, starting fresh');
  }
}

// Save database
function saveDB() {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error('Error saving database:', e);
  }
}

loadDB();

// Helper functions
function getOrCreateUser(username) {
  const cleanUsername = username.toLowerCase().trim();
  if (!db.users[cleanUsername]) {
    db.users[cleanUsername] = {
      username: cleanUsername,
      total_minutes: 0,
      sessions: 0,
      created_at: new Date().toISOString()
    };
    saveDB();
  }
  return cleanUsername;
}

function getCurrentTime() {
  return Math.floor(Date.now() / 1000);
}

// Extract username from either URL param or query string
function getUsername(req) {
  const username = req.params.username || req.query.username;
  if (!username) {
    throw new Error('نام کاربری مشخص نشده');
  }
  return username.toLowerCase().trim();
}

// ============ ENDPOINTS ============

// START TIMER
app.all(['/api/start/:username', '/api/start'], (req, res) => {
  try {
    const username = getOrCreateUser(getUsername(req));

    if (db.timers[username]) {
      const timer = db.timers[username];
      if (timer.is_paused) {
        // Resume timer
        const pausedDuration = timer.paused_time;
        db.timers[username].is_paused = false;
        db.timers[username].paused_time = 0;
        db.timers[username].start_time = getCurrentTime() - pausedDuration;
        saveDB();
        res.json({ success: true, message: `✅ تایمر ${username} ادامه یافت!` });
      } else {
        res.json({ success: false, message: `⏱️ تایمر ${username} در حال اجراست!` });
      }
    } else {
      // Create new timer
      db.timers[username] = {
        start_time: getCurrentTime(),
        paused_time: 0,
        is_paused: false
      };
      saveDB();
      res.json({ success: true, message: `🎯 تایمر ${username} شروع شد!` });
    }
  } catch (err) {
    res.json({ success: false, message: `❌ خطا: ${err.message}` });
  }
});

// PAUSE TIMER
app.all(['/api/pause/:username', '/api/pause'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    if (!db.timers[username]) {
      return res.json({ success: false, message: `⚠️ تایمر ${username} شروع نشده!` });
    }

    const timer = db.timers[username];
    if (timer.is_paused) {
      return res.json({ success: false, message: `⏸️ تایمر قبلا متوقف شده!` });
    }

    const elapsedSeconds = getCurrentTime() - timer.start_time;
    db.timers[username].is_paused = true;
    db.timers[username].paused_time = elapsedSeconds;
    saveDB();

    const minutes = Math.floor(elapsedSeconds / 60);
    const seconds = elapsedSeconds % 60;
    res.json({ 
      success: true, 
      message: `⏸️ تایمر ${username} متوقف شد! (${minutes}دقیقه ${seconds}ثانیه)`
    });
  } catch (err) {
    res.json({ success: false, message: `❌ خطا: ${err.message}` });
  }
});

// STOP TIMER (save session)
app.all(['/api/stop/:username', '/api/stop'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    if (!db.timers[username]) {
      return res.json({ success: false, message: `⚠️ تایمر ${username} شروع نشده!` });
    }

    const timer = db.timers[username];
    let elapsedSeconds;
    if (timer.is_paused) {
      elapsedSeconds = timer.paused_time;
    } else {
      elapsedSeconds = getCurrentTime() - timer.start_time;
    }

    const minutes = Math.floor(elapsedSeconds / 60);

    // Update user stats
    if (!db.users[username]) {
      getOrCreateUser(username);
    }
    db.users[username].total_minutes += minutes;
    db.users[username].sessions += 1;

    // Delete active timer
    delete db.timers[username];
    saveDB();

    res.json({ 
      success: true, 
      message: `✅ جلسه ${username} ثبت شد! (${minutes} دقیقه)`
    });
  } catch (err) {
    res.json({ success: false, message: `❌ خطا: ${err.message}` });
  }
});

// GET USER STATS
app.get(['/api/stats/:username', '/api/stats'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    const user = db.users[username];
    if (!user) {
      return res.json({ 
        username: username,
        total_minutes: 0,
        sessions: 0,
        current_session_minutes: 0,
        timer_active: false,
        timer_paused: false
      });
    }

    let current_session_minutes = 0;
    let timer_active = false;
    let timer_paused = false;

    if (db.timers[username]) {
      timer_active = true;
      const timer = db.timers[username];
      if (timer.is_paused) {
        timer_paused = true;
        current_session_minutes = Math.floor(timer.paused_time / 60);
      } else {
        const elapsed = getCurrentTime() - timer.start_time;
        current_session_minutes = Math.floor(elapsed / 60);
      }
    }

    res.json({
      username: user.username,
      total_minutes: user.total_minutes,
      sessions: user.sessions,
      current_session_minutes: current_session_minutes,
      timer_active: timer_active,
      timer_paused: timer_paused
    });
  } catch (err) {
    res.json({ success: false, message: `❌ خطا: ${err.message}` });
  }
});

// GET LEADERBOARD
app.get('/api/leaderboard', (req, res) => {
  const rows = Object.values(db.users)
    .sort((a, b) => b.total_minutes - a.total_minutes)
    .slice(0, 20);

  let leaderboard = '🏆 جدول رتبه‌بندی:\n';
  rows.forEach((row, index) => {
    const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
    leaderboard += `${medal} ${row.username}: ${row.total_minutes} دقیقه (${row.sessions} جلسه)\n`;
  });

  res.json({ 
    success: true, 
    leaderboard: leaderboard,
    data: rows
  });
});

// GET USER RANK
app.get(['/api/rank/:username', '/api/rank'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    const rows = Object.values(db.users)
      .sort((a, b) => b.total_minutes - a.total_minutes);

    const userIndex = rows.findIndex(r => r.username === username);
    if (userIndex === -1) {
      return res.json({ 
        rank: rows.length + 1, 
        total_users: rows.length,
        username: username,
        total_minutes: 0,
        message: `${username} هنوز تایمری ثبت نکرده`
      });
    }

    res.json({
      rank: userIndex + 1,
      total_users: rows.length,
      username: username,
      total_minutes: rows[userIndex].total_minutes,
      message: `${username} در رتبه ${userIndex + 1} از ${rows.length} نفر`
    });
  } catch (err) {
    res.json({ success: false, message: `❌ خطا: ${err.message}` });
  }
});

// Test endpoint
app.get('/api/test', (req, res) => {
  res.json({ status: 'سرور در حال کار است! ✅' });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 سرور در حال اجراست: http://localhost:${PORT}`);
  console.log(`📊 تست کنید: http://localhost:${PORT}/api/test`);
});
