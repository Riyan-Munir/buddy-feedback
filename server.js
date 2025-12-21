require('dotenv').config();
const express = require('express');
const cors = require('cors');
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
  process.env.GEMINI_API_KEY_3
];

// Middleware to verify Firebase token
async function verifyFirebaseToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const idToken = authHeader.split(' ')[1];
  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.user = decodedToken;
    next();
  } catch (err) {
    console.error('Firebase token error:', err.message);
    res.status(401).json({ error: 'Unauthorized' });
  }
}

// Function to try sending request across multiple API keys
async function generateFeedbackWithRetries(prompt) {
  for (let i = 0; i < geminiKeys.length; i++) {
    const apiKey = geminiKeys[i];
    const ai = new GoogleGenAI({ apiKey });
    try {
      const result = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
      });

      let feedback = 'Feedback generated successfully';
      if (result?.candidates?.length) {
        const candidate = result.candidates[0];
        const content = candidate.content;
        if (content?.parts && Array.isArray(content.parts)) {
          feedback = content.parts.map(p => p.text || '').join('\n').trim();
        } else if (content?.text) {
          feedback = content.text.trim();
        }
      }
      return feedback;
    } catch (err) {
      console.error(`API key ${i + 1} failed:`, err.message);
      // try next key
    }
  }
  throw new Error('All API keys failed to generate feedback');
}

// Route to handle quiz feedback
app.post('/send-feedback', verifyFirebaseToken, async (req, res) => {
  const { message } = req.body;
  if (!message) return res.status(400).json({ error: 'Message required' });

  const prompt = `User with UID ${req.user.uid}: ${message}
Generate a personalized feedback message. 
Do not mention any email or username. 
Keep the feedback within 100 words. 
Do not add phrases like "Sincerely, The [Your Platform Name] Team".`;

  try {
    const feedback = await generateFeedbackWithRetries(prompt);
    res.json({ message: feedback });
  } catch (err) {
    console.error('Feedback generation failed with all keys:', err.message);
    res.status(500).json({ error: 'Failed to generate feedback with all API keys' });
  }
});

app.listen(port, () =>
  console.log(`🚀 Feedback Server running at http://localhost:${port}`)
);
