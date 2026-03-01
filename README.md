# GAN Movie Recommendation System

Full-stack GAN-style movie recommendation app with:
- Backend: Node.js + Express API
- Frontend: React + Vite
- Data source: Live internet movie data from OMDb API (no local dummy dataset)

## Project Structure

- `backend/`: API server with simulated GAN training and ranking logic
- `frontend/`: React web app for training and generating recommendations

## Setup

1. Install root dependency:
   `npm install`
2. Install backend and frontend dependencies:
   `npm run install:all`

## Optional Environment Variable

- `OMDB_API_KEY`: Your OMDb API key (recommended)
- If omitted, backend uses demo key `thewdb` (can be rate-limited)

## Run in Development

1. Start frontend and backend:
   `npm run dev`
2. Frontend:
   `http://localhost:5173`
3. Backend:
   `http://localhost:5000`

## GAN API Endpoints

- `GET /api/health` - health + model state
- `GET /api/movies?genre=&language=&minRating=` - browse/filter internet movies
- `POST /api/gan/train` - simulated GAN training
- `POST /api/gan/recommend` - GAN-scored recommendations from internet movies
- `POST /api/recommend` - compatibility alias to GAN recommend

### Example `POST /api/gan/train` body

```json
{
  "epochs": 5
}
```

### Example `POST /api/gan/recommend` body

```json
{
  "likedGenres": ["Sci-Fi", "Drama"],
  "preferredLanguage": "English",
  "minRating": 7,
  "limit": 8,
  "latentNoise": 0.35,
  "discriminatorWeight": 0.65
}
```
