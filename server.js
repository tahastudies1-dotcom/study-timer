const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());

const dbPath = path.join(__dirname, 'study.json');

const db = {
  users: {},
  timers: {}
};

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

function saveDB() {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error('Error saving database:', e);
  }
}

loadDB();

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

function getUsername(req) {
  const username = req.params.username || req.query.username;
  if (!username) {
    throw new Error('Username not provided');
  }
  return username.toLowerCase().trim();
}

app.all(['/api/start/:username', '/api/start'], (req, res) => {
  try {
    const username = getOrCreateUser(getUsername(req));

    if (db.timers[username]) {
      const timer = db.timers[username];
      if (timer.is_paused) {
        const pausedDuration = timer.paused_time;
        db.timers[username].is_paused = false;
        db.timers[username].paused_time = 0;
        db.timers[username].start_time = getCurrentTime() - pausedDuration;
        saveDB();
        res.type("text/plain").send(`✅ @${username} resumed! 🚀`);
      } else {
        res.type("text/plain").send(`⏱️ @${username} already running!`);
      }
    } else {
      db.timers[username] = {
        start_time: getCurrentTime(),
        paused_time: 0,
        is_paused: false
      };
      saveDB();
      res.type("text/plain").send(`🎯 @${username} started! 🔥`);
    }
  } catch (err) {
    res.type("text/plain").send(`❌ Error: ${err.message}`);
  }
});

app.all(['/api/pause/:username', '/api/pause'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    if (!db.timers[username]) {
      return res.type("text/plain").send(`⚠️ @${username} timer not started!`);
    }

    const timer = db.timers[username];
    if (timer.is_paused) {
      return res.type("text/plain").send(`⏸️ Timer already paused!`);
    }

    const elapsedSeconds = getCurrentTime() - timer.start_time;
    db.timers[username].is_paused = true;
    db.timers[username].paused_time = elapsedSeconds;
    saveDB();

    const minutes = Math.floor(elapsedSeconds / 60);
    const seconds = elapsedSeconds % 60;
    res.type("text/plain").send(`⏸️ @${username} paused! (${minutes}m ${seconds}s)`);
  } catch (err) {
    res.type("text/plain").send(`❌ Error: ${err.message}`);
  }
});

app.all(['/api/stop/:username', '/api/stop'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    if (!db.timers[username]) {
      return res.type("text/plain").send(`⚠️ @${username} timer not started!`);
    }

    const timer = db.timers[username];
    let elapsedSeconds;
    if (timer.is_paused) {
      elapsedSeconds = timer.paused_time;
    } else {
      elapsedSeconds = getCurrentTime() - timer.start_time;
    }

    const minutes = Math.floor(elapsedSeconds / 60);

    if (!db.users[username]) {
      getOrCreateUser(username);
    }
    db.users[username].total_minutes += minutes;
    db.users[username].sessions += 1;

    delete db.timers[username];
    saveDB();

    res.type("text/plain").send(`🏆 @${username} logged! +${minutes}m`);
  } catch (err) {
    res.type("text/plain").send(`❌ Error: ${err.message}`);
  }
});

app.get(['/api/stats/:username', '/api/stats'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();
    const user = db.users[username];
    
    let total_minutes = user ? user.total_minutes : 0;
    let sessions = user ? user.sessions : 0;
    let current_session_minutes = 0;
    let timer_status = '';

    if (db.timers[username]) {
      const timer = db.timers[username];
      if (timer.is_paused) {
        timer_status = '⏸️ (paused)';
        current_session_minutes = Math.floor(timer.paused_time / 60);
      } else {
        timer_status = '⏱️ (running)';
        const elapsed = getCurrentTime() - timer.start_time;
        current_session_minutes = Math.floor(elapsed / 60);
      }
    }

    let message = `📊 @${username}: ${total_minutes}m | ${sessions} sessions`;
    if (timer_status) {
      message += ` ${timer_status} (session: ${current_session_minutes}m)`;
    }

    res.type('text/plain').send(message);
  } catch (err) {
    res.type('text/plain').send(`❌ Error: ${err.message}`);
  }
});

app.get('/api/leaderboard', (req, res) => {
  const rows = Object.values(db.users)
    .sort((a, b) => b.total_minutes - a.total_minutes)
    .slice(0, 20);

  let leaderboard = '🏆 Leaderboard:';
  if (rows.length === 0) {
    leaderboard += ' No data yet';
  } else {
    rows.forEach((row, index) => {
      const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
      leaderboard += ` | ${medal} @${row.username}: ${row.total_minutes}m`;
    });
  }

  res.type('text/plain').send(leaderboard);
});

app.get(['/api/rank/:username', '/api/rank'], (req, res) => {
  try {
    const username = getUsername(req).toLowerCase().trim();

    const rows = Object.values(db.users)
      .sort((a, b) => b.total_minutes - a.total_minutes);

    const userIndex = rows.findIndex(r => r.username === username);
    const rank = userIndex === -1 ? rows.length + 1 : userIndex + 1;
    const totalMinutes = userIndex === -1 ? 0 : rows[userIndex].total_minutes;

    let message = `🏆 @${username}: Rank #${rank}/${rows.length} (${totalMinutes}m)`;
    res.type('text/plain').send(message);
  } catch (err) {
    res.type('text/plain').send(`❌ Error: ${err.message}`);
  }
});

app.get('/api/test', (req, res) => {
  res.json({ status: 'Server online ✅' });
});

app.listen(PORT, () => {
  console.log(`🚀 Server running: http://localhost:${PORT}`);
  console.log(`📊 Test: http://localhost:${PORT}/api/test`);
});
