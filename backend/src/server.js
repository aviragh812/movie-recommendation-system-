import express from "express";
import cors from "cors";

const app = express();
const PORT = 5000;
const OMDB_KEY = process.env.OMDB_API_KEY || "thewdb";
const OMDB_BASE = "https://www.omdbapi.com/";
const CACHE_TTL_MS = 1000 * 60 * 60 * 6;

app.use(cors());
app.use(express.json());

const normalize = (value) => String(value || "").trim().toLowerCase();
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const modelState = {
  trainedEpochs: 0,
  generatorLoss: 1,
  discriminatorLoss: 1,
  updatedAt: null
};

const movieCache = {
  items: [],
  fetchedAt: 0
};

const normalizedHash = (input) => {
  const text = String(input || "");
  let hash = 0;

  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 1000003;
  }

  return (hash % 1000) / 1000;
};

const parseYear = (value) => {
  const match = String(value || "").match(/\d{4}/);
  return match ? Number(match[0]) : 0;
};

const toNumberOrZero = (value) => {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : 0;
};

const parseLanguages = (value) => {
  return String(value || "")
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean);
};

const normalizePosterUrl = (url) => {
  if (!url || url === "N/A") {
    return "";
  }

  return String(url).replace(/^http:\/\//i, "https://");
};

const hasPrimaryLanguageMatch = (movie, normalizedLanguage) => {
  if (!normalizedLanguage) {
    return true;
  }

  // Check if any of the movie's languages match
  return movie.languages.some(lang => normalize(lang) === normalizedLanguage);
};

const fetchJson = async (url) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Upstream request failed (${response.status})`);
  }

  return response.json();
};

const searchOmdb = async (term, page = 1) => {
  try {
    const url = `${OMDB_BASE}?apikey=${OMDB_KEY}&s=${encodeURIComponent(term)}&type=movie&page=${page}`;
    const data = await fetchJson(url);

    if (data.Response === "False") {
      return [];
    }

    return data.Search || [];
  } catch {
    return [];
  }
};

const fetchMovieDetail = async (imdbID) => {
  try {
    const url = `${OMDB_BASE}?apikey=${OMDB_KEY}&i=${encodeURIComponent(imdbID)}&plot=short`;
    const detail = await fetchJson(url);

    if (detail.Response === "False") {
      return null;
    }

    return detail;
  } catch {
    return null;
  }
};

const fetchInternetMovies = async () => {
  const now = Date.now();
  if (movieCache.items.length > 0 && now - movieCache.fetchedAt < CACHE_TTL_MS) {
    return movieCache.items;
  }

  // Expanded search terms for all languages
  const searchTerms = [
    // English
    "science fiction", "action", "drama", "comedy", "thriller",
    "romance", "animation", "adventure", "horror", "mystery",
    // Hindi/Bollywood
    "bollywood", "hindi movie", "hindi film",
    // Japanese
    "japanese movie", "japanese anime", "japanese drama",
    // Korean
    "korean movie", "korean drama", "korean film",
    // Spanish
    "spanish movie", "spanish film", "pelicula española",
    // French
    "french movie", "french film", "film français"
  ];

  // Fetch multiple pages for each search term
  const pagePromises = [];
  for (const term of searchTerms) {
    for (let page = 1; page <= 2; page++) {
      pagePromises.push(searchOmdb(term, page));
    }
  }

  const allSearches = await Promise.all(pagePromises);
  const uniqueIds = [...new Set(allSearches.flat().map((item) => item.imdbID).filter(Boolean))].slice(0, 150);

  // Fetch details in batches
  const detailResults = [];
  for (let i = 0; i < uniqueIds.length; i += 10) {
    const batch = uniqueIds.slice(i, i + 10);
    const batchResults = await Promise.all(batch.map((id) => fetchMovieDetail(id)));
    detailResults.push(...batchResults);
  }

  const movies = detailResults
    .filter(Boolean)
    .map((movie) => {
      const languages = parseLanguages(movie.Language);

      return {
        id: movie.imdbID,
        title: movie.Title,
        genre: String(movie.Genre || "")
          .split(",")
          .map((g) => g.trim())
          .filter(Boolean),
        languages,
        language: languages[0] || "Unknown",
        year: parseYear(movie.Year),
        rating: toNumberOrZero(movie.imdbRating),
        description: movie.Plot && movie.Plot !== "N/A" ? movie.Plot : "No description available.",
        image: normalizePosterUrl(movie.Poster),
        runtime: movie.Runtime && movie.Runtime !== "N/A" ? movie.Runtime : "Unknown",
        director: movie.Director && movie.Director !== "N/A" ? movie.Director : "Unknown"
      };
    })
    .filter((movie) => movie.title);

  movieCache.items = movies;
  movieCache.fetchedAt = now;

  return movies;
};

const getDiscriminatorScore = (movie, normalizedGenres, normalizedLanguage, minRating) => {
  let score = 0;

  for (const genre of movie.genre) {
    if (normalizedGenres.includes(normalize(genre))) {
      score += 0.32;
    }
  }

  if (hasPrimaryLanguageMatch(movie, normalizedLanguage)) {
    score += normalizedLanguage ? 0.2 : 0;
  }

  if (movie.rating >= minRating) {
    score += 0.2;
  }

  const ratingBoost = clamp((movie.rating - 4) / 6, 0, 1) * 0.18;
  const recencyBoost = clamp((movie.year - 1980) / 50, 0, 1) * 0.1;

  return clamp(score + ratingBoost + recencyBoost, 0, 1.25);
};

const getGeneratorScore = (movie, latentNoise) => {
  const base = normalizedHash(`${movie.title}:${movie.year}`);
  const noise = clamp(Number(latentNoise || 0), 0, 1);
  const mixed = (base * (1 - noise) + (1 - base) * noise) * 1.12;
  return clamp(mixed, 0, 1);
};

const runGanRanking = (movies, { likedGenres = [], preferredLanguage = "", minRating = 0, limit = 6, latentNoise = 0.35, discriminatorWeight = 0.65 }) => {
  const normalizedGenres = likedGenres.map(normalize).filter(Boolean);
  const normalizedLanguage = normalize(preferredLanguage);
  const alpha = clamp(Number(discriminatorWeight || 0.65), 0, 1);
  const numericMinRating = Number(minRating || 0);

  return movies
    .filter((movie) => hasPrimaryLanguageMatch(movie, normalizedLanguage))
    .map((movie) => {
      const discriminatorScore = getDiscriminatorScore(movie, normalizedGenres, normalizedLanguage, numericMinRating);
      const generatorScore = getGeneratorScore(movie, latentNoise);
      const ganScore = alpha * discriminatorScore + (1 - alpha) * generatorScore;

      return {
        ...movie,
        score: Number((ganScore * 10).toFixed(2)),
        gan: {
          discriminatorScore: Number(discriminatorScore.toFixed(3)),
          generatorScore: Number(generatorScore.toFixed(3)),
          ganScore: Number(ganScore.toFixed(3))
        }
      };
    })
    .filter((movie) => movie.rating >= numericMinRating)
    .sort((a, b) => b.gan.ganScore - a.gan.ganScore || b.rating - a.rating)
    .slice(0, Number(limit || 6));
};

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    message: "GAN movie recommendation backend is running.",
    model: modelState,
    source: "OMDb internet data"
  });
});

app.get("/api/movies", async (req, res) => {
  try {
    const genre = normalize(req.query.genre);
    const language = normalize(req.query.language);
    const minRating = Number(req.query.minRating || 0);

    const movies = await fetchInternetMovies();

    const filtered = movies.filter((movie) => {
      const matchesGenre = !genre || movie.genre.some((g) => normalize(g) === genre);
      const matchesLanguage = hasPrimaryLanguageMatch(movie, language);
      const matchesRating = Number(movie.rating) >= minRating;

      return matchesGenre && matchesLanguage && matchesRating;
    });

    res.json(filtered);
  } catch (error) {
    res.status(502).json({ ok: false, message: "Unable to fetch movie data from internet source.", error: String(error.message || error) });
  }
});

app.post("/api/gan/train", (req, res) => {
  const { epochs = 5 } = req.body || {};
  const numericEpochs = clamp(Number(epochs || 1), 1, 50);

  for (let i = 0; i < numericEpochs; i += 1) {
    modelState.trainedEpochs += 1;
    modelState.generatorLoss = Number((Math.max(0.06, modelState.generatorLoss * 0.96)).toFixed(4));
    modelState.discriminatorLoss = Number((Math.max(0.05, modelState.discriminatorLoss * 0.95)).toFixed(4));
  }

  modelState.updatedAt = new Date().toISOString();

  res.json({
    ok: true,
    message: `Simulated GAN training completed for ${numericEpochs} epoch(s).`,
    model: modelState
  });
});

app.post("/api/gan/recommend", async (req, res) => {
  try {
    const payload = req.body || {};
    const movies = await fetchInternetMovies();
    const recommendations = runGanRanking(movies, payload);

    res.json({
      input: payload,
      model: modelState,
      recommendations,
      source: "OMDb internet data"
    });
  } catch (error) {
    res.status(502).json({ ok: false, message: "Unable to generate recommendations from internet movie data.", error: String(error.message || error) });
  }
});

app.post("/api/recommend", async (req, res) => {
  try {
    const payload = req.body || {};
    const movies = await fetchInternetMovies();
    const recommendations = runGanRanking(movies, payload);
    res.json({ input: payload, model: modelState, recommendations, source: "OMDb internet data" });
  } catch (error) {
    res.status(502).json({ ok: false, message: "Unable to generate recommendations from internet movie data.", error: String(error.message || error) });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
