const express = require('express');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const PORT = process.env.CLIENT_PORT || 3000;

// EJS setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Routes
app.get('/', (req, res) => {
    res.render('index', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});

app.get('/register', (req, res) => {
    res.render('register', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});

app.get('/dashboard', (req, res) => {
    res.render('dashboard', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});

app.get('/leaderboard', (req, res) => {
    res.render('leaderboard', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});

app.get('/play', (req, res) => {
    res.render('play', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});

app.get('/history', (req, res) => {
    res.render('history', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});

// All other routes should also point to the main app
app.get('*', (req, res) => {
    res.render('index', {
        API_URL: process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`
    });
});


app.listen(PORT, () => {
    console.log(`Client server running on http://localhost:${PORT}`);
});
