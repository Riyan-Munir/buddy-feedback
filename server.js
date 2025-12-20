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
    req.user = decodedToken; // contains uid
    next();
  } catch (err) {
    console.error('Firebase token error:', err.message);
    res.status(401).json({ error: 'Unauthorized' });
  }
}

// Route to handle quiz feedback
app.post('/send-feedback', verifyFirebaseToken, async (req, res) => {
  const { message } = req.body; // now just use msg
  if (!message) return res.status(400).json({ error: 'Message required' });

  // Single prompt using only the incoming message
  const prompt = `User with UID ${req.user.uid}: ${message}
Generate a personalized feedback message. 
Do not mention any email or username. 
Keep the feedback within 100 words. 
Do not add phrases like "Sincerely, The [Your Platform Name] Team".`;

  try {
    const apiKey = getApiKey();
    const ai = new GoogleGenAI({ apiKey });

    const result = await ai.models.generateContent({
      model: modelName,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });

    // Parse Gemini response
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

    res.json({ message: feedback });
  } catch (err) {
    console.error('Feedback generation error:', err);
    res.status(500).json({ error: 'Failed to generate feedback' });
  }
});

app.listen(port, () =>
  console.log(`🚀 Feedback Server running at http://localhost:${port}`)
);
