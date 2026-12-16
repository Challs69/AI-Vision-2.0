# VisionMate – AI-Powered Visual Assistant

VisionMate is a free, zero-API-key, browser-based visual assistant designed to help blind and visually impaired users understand their surroundings through live object detection, OCR text reading, continuous hazard monitoring, and natural voice commands.

## Features

- **100% Free & Browser-Based**: Runs TensorFlow.js (`coco-ssd`), Tesseract.js (OCR), and the Web Speech API directly in the browser with no paid APIs or API keys.
- **Live Camera Recognition**: Supports laptop webcams and mobile rear/front cameras (`Switch Camera`).
- **Hybrid Continuous Monitoring**: Announces newly appearing objects, obstacles directly ahead, and approaching hazards (people, vehicles) with smart cooldowns to prevent repetitive chatter.
- **OCR Text Reading**: Captures a contrast-enhanced frame and reads printed signs, labels, and documents aloud via Tesseract.js.
- **Voice Assistant & Keyboard Shortcuts**: Hands-free voice recognition plus keyboard shortcuts (`D`, `I`, `R`, `H`, `M`, `V`, `C`, `P`, `Esc`) and WCAG-friendly live regions.

## Running Locally

Because browsers require `http://localhost` (or `https://`) for camera and microphone permissions, serve the folder with any static HTTP server:

```bash
cd visionmate
python -m http.server 8080
```

Then open `http://localhost:8080` in Chrome, Edge, or Safari.
