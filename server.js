require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');
const admin = require('firebase-admin');

const app = express();
const port = process.env.FEEDBACK_PORT || 6060;

app.use(cors({
    origin: 'https://api-testengine.netlify.app'
}));

app.use(express.json());

// Load Firebase Admin SDK
const serviceAccount = JSON.parse(
  Buffer.from(process.env.FIREBASE_JSON, 'base64').toString('utf8')
);
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// Gemini API setup
const modelName = 'gemini-2.5-flash';
const geminiKeys = [
  process.env.GEMINI_API_KEY_1,
  process.env.GEMINI_API_KEY_2,
];
let apiCallCount = 0;
function getApiKey() {
  const index = Math.floor(apiCallCount / 1000);
  apiCallCount++;
  return geminiKeys[index % geminiKeys.length];
}

// Middleware to verify Firebase token
async function verifyFirebaseToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const idToken = authHeader.split(' ')[1];
  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.user = decodedToken; // contains uid only if you want
    next();
  } catch (err) {
    console.error('Firebase token error:', err.message);
    res.status(401).json({ error: 'Unauthorized' });
  }
}

// Route to handle quiz feedback
app.post('/send-feedback', verifyFirebaseToken, async (req, res) => {
  const { quizStats, cheatingDetected } = req.body;
  if (!quizStats) return res.status(400).json({ error: 'Quiz stats required' });

  // Only include UID in the AI prompt
  const prompt = cheatingDetected
    ? `User with UID ${req.user.uid} attempted cheating. Generate a polite warning message without using any email or username.`
    : `User with UID ${req.user.uid} completed a quiz with stats: ${JSON.stringify(
        quizStats
      )}. Generate an encouraging personalized feedback message without mentioning email or username. Don't add Sincerely,The [Your Platform Name] Team and related type of text which needs to be filled, keep the feedback with in 100 words`;

  try {
    const apiKey = getApiKey();
    const ai = new GoogleGenAI({ apiKey });

    const result = await ai.models.generateContent({
      model: modelName,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });

    // Parse Gemini response
    let message = 'Feedback generated successfully';
    if (result?.candidates?.length) {
      const candidate = result.candidates[0];
      const content = candidate.content;
      if (content?.parts && Array.isArray(content.parts)) {
        message = content.parts.map(p => p.text || '').join('\n').trim();
      } else if (content?.text) {
        message = content.text.trim();
      }
    }

    res.json({ message });
  } catch (err) {
    console.error('Feedback generation error:', err);
    res.status(500).json({ error: 'Failed to generate feedback' });
  }
});

app.listen(port, () =>
  console.log(`🚀 Feedback Server running at http://localhost:${port}`)
);
