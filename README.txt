CAREPOINT CLINIC - MONGODB EDITION

Folder structure:
  index.html
  backend/server.js
  backend/package.json
  backend/.env.example
  backend/.gitignore

1) Backend setup
   - Install Node.js 20.19+ (recommended for Mongoose 9).
   - Open terminal in the backend folder.
   - Run: npm install
   - Copy .env.example to a new file named .env
   - Fill in MONGO_URI with your NEW MongoDB Atlas connection string.
   - Set ADMIN_EMAIL and a strong ADMIN_PASSWORD.
   - Set JWT_SECRET to a long random secret (32+ characters).
   - Run: npm start
   - Check http://localhost:5000/api/health (should say database connected).

2) Frontend setup
   - Open index.html with VS Code Live Server (recommended), not as a file if avoidable.
   - For local testing, frontend talks to http://localhost:5000.
   - If frontend is hosted separately, set window.CAREPOINT_API_URL to your deployed backend URL before this page's script runs, and set FRONTEND_ORIGIN in backend .env to the frontend origin.

3) Admin login
   - Use the ADMIN_EMAIL and ADMIN_PASSWORD from backend/.env.
   - Admin sessions expire after 8 hours.
   - Admin appointment/settings endpoints require a signed JWT.

4) Important
   - Never share your .env file or commit it to GitHub.
   - Your old MongoDB password was exposed in chat. Change/rotate that Atlas database user's password and use the NEW URI in .env.
   - For real public deployment, use HTTPS, configure FRONTEND_ORIGIN, set strong unique secrets, and deploy backend and frontend to reachable hosting. localhost only works on the same computer.
   - Appointment status values in MongoDB are Pending, Confirmed, Completed, Cancelled. The UI's Approve action maps to Confirmed; Reject maps to Cancelled.
   - WhatsApp messages are prefilled only; the clinic must press Send.
   - Payment tracking is manual; this project does not process or verify online payments.
