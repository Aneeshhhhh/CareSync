# CareSync 🩺

**CareSync** is an AI-powered voice assistant designed to provide proactive, hands-free medical decision support for caregivers. By combining conversational AI with real-world situational awareness, CareSync helps bridge the gap between noticing a symptom and taking life-saving action.

> [!IMPORTANT]
> **Hackathon MVP Status:** This project is currently in its **Minimum Viable Product (MVP)** stage, strictly adhering to the **20% completion limit** as per the hackathon rulebook. It is a proof-of-concept focused on demonstrating core AI voice analysis and emergency response automation, developed as an entry for the [Hackathon Name/Event].

---

## 🚀 Key Features

### 1. Hands-Free Voice Assistant 🎤
- **Continuous Listening:** Designed for eyes-busy, hands-busy caregiver environments.
- **Smart Silence Detection:** Automatically processes and responds after a short pause in speech.
- **Persistent AI Session:** Remembers previous inputs in the conversation to build a complete medical assessment.

### 2. Proactive Emergency Layer 🚨
- **Risk Assessment:** Automatically classifies medical risk as **LOW**, **MEDIUM**, or **HIGH** based on vitals and symptoms.
- **Nearby Hospital Lookup:** In **HIGH** risk situations, the system automatically fetches and displays the 3 nearest medical facilities in Pune/Solapur.
- **Voice-Guided Action:** The AI explicitly directs the caregiver to the nearest hospital while providing immediate first-aid instructions.

### 3. Medical Vitals Tracking 📊
- Extracts and tracks **Heart Rate (Pulse), Blood Pressure, SpO2, and Temperature** directly from the conversation.
- Displays recommendations for common medications and immediate next steps.

---

## 🛠️ Architecture

### Frontend (React + Vite)
- **Framework:** React with TypeScript.
- **Styling:** Vanilla CSS + Tailwind CSS for layouts.
- **Animations:** Framer Motion for smooth UI transitions (e.g., medical facility cards fading in during emergencies).
- **Icons:** Lucide-react.

### Backend (Node.js + Express)
- **AI Core:** Google Gemini Pro (`models/gemini-flash-latest`) for symptom analysis and voice response generation.
- **API:**
  - `/api/ai/care-signal`: Primary health analysis endpoint.
  - `/api/hospitals`: Location-based emergency facility lookup.

---

## 🚦 Getting Started

### Prerequisites
- Node.js (v18+)
- A Google Cloud API Key for **Gemini API**.

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Aneeshhhhh/CareSync.git
   cd CareSync
   ```

2. **Backend Setup:**
   ```bash
   cd backend
   npm install
   # Rename .env.example to .env and add your GEMINI_API_KEY
   cp .env.example .env
   npm run dev
   ```

3. **Frontend Setup:**
   ```bash
   cd ..
   npm install
   # Ensure .env matches the backend URL (default is http://localhost:5000/api)
   cp .env.example .env
   npm run dev
   ```

---

## 🛡️ Note on Safety
CareSync is a decision-support tool and **not a substitute for professional medical advice**. In any acute emergency, always contact primary emergency services (e.g., 108) immediately.

---
*Developed as part of an AI-driven emergency response upgrade.*
