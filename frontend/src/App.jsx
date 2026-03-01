import { useMemo, useState } from "react";

const API_BASE = "http://localhost:5000/api";
const POSTER_FALLBACK = "/poster-fallback.svg";

const ALL_GENRES = [
  "Action",
  "Adventure",
  "Animation",
  "Biography",
  "Comedy",
  "Crime",
  "Drama",
  "Fantasy",
  "Romance",
  "Sci-Fi",
  "Sport",
  "Thriller"
];

const LANGUAGES = ["", "English", "Hindi", "Japanese", "Korean", "Spanish", "French"];

function RecommendationCard({ movie }) {
  return (
    <article className="movie-card">
      <div className="poster-wrap">
        <img
          className="poster"
          src={movie.image || POSTER_FALLBACK}
          alt={`${movie.title} poster`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.src = POSTER_FALLBACK;
          }}
        />
      </div>

      <div className="movie-content">
        <h3>{movie.title}</h3>
        <p className="meta">
          {movie.year || "NA"} | {(movie.languages && movie.languages.length > 0 ? movie.languages.join(" / ") : movie.language || "Unknown")} | IMDb {movie.rating || "NA"}
        </p>
        <p className="genres">{(movie.genre || []).join(", ")}</p>
        <p className="sub-meta">Director: {movie.director || "Unknown"} | Runtime: {movie.runtime || "Unknown"}</p>
        <p>{movie.description}</p>

        {movie.gan ? (
          <div className="gan-stats">
            <span className="score">GAN: {movie.gan.ganScore}</span>
            <span>Generator: {movie.gan.generatorScore}</span>
            <span>Discriminator: {movie.gan.discriminatorScore}</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function App() {
  const [selectedGenres, setSelectedGenres] = useState(["Sci-Fi", "Drama"]);
  const [language, setLanguage] = useState("English");
  const [minRating, setMinRating] = useState(7.0);
  const [latentNoise, setLatentNoise] = useState(0.35);
  const [discriminatorWeight, setDiscriminatorWeight] = useState(0.65);
  const [epochs, setEpochs] = useState(5);
  const [results, setResults] = useState([]);
  const [allMovies, setAllMovies] = useState([]);
  const [modelInfo, setModelInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const selectedSummary = useMemo(() => {
    return selectedGenres.length > 0 ? selectedGenres.join(", ") : "No genres selected";
  }, [selectedGenres]);

  const toggleGenre = (genre) => {
    setSelectedGenres((prev) => {
      if (prev.includes(genre)) {
        return prev.filter((g) => g !== genre);
      }

      return [...prev, genre];
    });
  };

  const fetchAllMovies = async () => {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams();
      if (language) params.append("language", language);
      params.append("minRating", String(minRating));

      const response = await fetch(`${API_BASE}/movies?${params.toString()}`);
      if (!response.ok) {
        throw new Error("Failed to fetch movies from internet source");
      }

      const data = await response.json();
      setAllMovies(data);
      setResults([]);
    } catch (err) {
      setError(err.message || "Something went wrong while loading movies.");
    } finally {
      setLoading(false);
    }
  };

  const trainGan = async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_BASE}/gan/train`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ epochs })
      });

      if (!response.ok) {
        throw new Error("GAN training request failed");
      }

      const data = await response.json();
      setModelInfo(data.model || null);
    } catch (err) {
      setError(err.message || "Something went wrong while training GAN.");
    } finally {
      setLoading(false);
    }
  };

  const getRecommendations = async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_BASE}/gan/recommend`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          likedGenres: selectedGenres,
          preferredLanguage: language,
          minRating,
          limit: 8,
          latentNoise,
          discriminatorWeight
        })
      });

      if (!response.ok) {
        throw new Error("Failed to fetch recommendations");
      }

      const data = await response.json();
      setResults(data.recommendations || []);
      setModelInfo(data.model || null);
      setAllMovies([]);
    } catch (err) {
      setError(err.message || "Something went wrong while loading recommendations.");
    } finally {
      setLoading(false);
    }
  };

  const listToRender = results.length > 0 ? results : allMovies;
  const listTitle = results.length > 0 ? "GAN Recommendations (Internet Movies)" : "Internet Movies";

  return (
    <main className="page">
      <section className="panel">
        <h1>GAN Movie Recommender</h1>
        <p>Light theme dashboard with live internet movie data and poster images.</p>

        {modelInfo ? (
          <div className="model-box">
            <strong>Model State</strong>
            <span>Epochs: {modelInfo.trainedEpochs}</span>
            <span>Generator Loss: {modelInfo.generatorLoss}</span>
            <span>Discriminator Loss: {modelInfo.discriminatorLoss}</span>
          </div>
        ) : null}

        <div className="controls">
          <div>
            <h2>Genres</h2>
            <div className="genre-grid">
              {ALL_GENRES.map((genre) => {
                const active = selectedGenres.includes(genre);
                return (
                  <button
                    key={genre}
                    type="button"
                    className={active ? "chip active" : "chip"}
                    onClick={() => toggleGenre(genre)}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
            <p className="selection">Selected: {selectedSummary}</p>
          </div>

          <div className="row">
            <label htmlFor="language">Language</label>
            <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {LANGUAGES.map((lang) => (
                <option key={lang || "all"} value={lang}>
                  {lang || "Any"}
                </option>
              ))}
            </select>
          </div>

          <div className="row">
            <label htmlFor="rating">Minimum IMDb Rating: {minRating}</label>
            <input
              id="rating"
              type="range"
              min="1"
              max="10"
              step="0.1"
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
            />
          </div>

          <div className="row">
            <label htmlFor="noise">Latent Noise: {latentNoise}</label>
            <input
              id="noise"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={latentNoise}
              onChange={(e) => setLatentNoise(Number(e.target.value))}
            />
          </div>

          <div className="row">
            <label htmlFor="discWeight">Discriminator Weight: {discriminatorWeight}</label>
            <input
              id="discWeight"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={discriminatorWeight}
              onChange={(e) => setDiscriminatorWeight(Number(e.target.value))}
            />
          </div>

          <div className="row">
            <label htmlFor="epochs">Train Epochs: {epochs}</label>
            <input
              id="epochs"
              type="range"
              min="1"
              max="20"
              step="1"
              value={epochs}
              onChange={(e) => setEpochs(Number(e.target.value))}
            />
          </div>

          <div className="actions">
            <button type="button" className="primary" onClick={trainGan} disabled={loading}>
              {loading ? "Running..." : "Train GAN"}
            </button>
            <button type="button" className="primary" onClick={getRecommendations} disabled={loading}>
              {loading ? "Running..." : "Generate Recommendations"}
            </button>
            <button type="button" className="secondary" onClick={fetchAllMovies} disabled={loading}>
              {loading ? "Running..." : "Load Movies"}
            </button>
          </div>
        </div>
      </section>

      <section className="results">
        <h2>{listTitle}</h2>
        {error ? <p className="error">{error}</p> : null}
        {!error && listToRender.length === 0 ? (
          <p className="empty">Click "Load Internet Movies" or "Generate Recommendations".</p>
        ) : null}

        <div className="movie-grid">
          {listToRender.map((movie) => (
            <RecommendationCard key={movie.id} movie={movie} />
          ))}
        </div>
      </section>
    </main>
  );
}

