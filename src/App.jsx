import React, { useCallback, useEffect, useRef, useState } from "react";
import { combinationSets, kanaSets } from "./kana.js";
import { formatScore, translations } from "./translations.js";

const START_DURATION = 5.0;
const MIN_DURATION = 3.5;
const SPEED_STEP = 0.05;
const MAX_ERRORS = 10;
const SCORE_STORAGE_KEY = "kana-fall-best-scores";
const STATS_STORAGE_KEY = "kana-fall-letter-stats";
const LANGUAGE_STORAGE_KEY = "kana-fall-language";
const EMPTY_BEST_SCORES = {
  hiragana: 0,
  katakana: 0,
  hiraganaCombinations: 0,
  katakanaCombinations: 0,
};
const STAT_COLUMNS = [
  { key: "incorrect", labelKey: "mistakes" },
  { key: "timeouts", labelKey: "timeouts" },
  { key: "correct", labelKey: "correct" },
];

function readBestScores() {
  const stored = window.localStorage.getItem(SCORE_STORAGE_KEY);
  if (!stored) return { ...EMPTY_BEST_SCORES };

  const parsed = JSON.parse(stored);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid saved scores");
  }

  const scores = {
    hiragana: parsed.hiragana,
    katakana: parsed.katakana,
    hiraganaCombinations: parsed.hiraganaCombinations === undefined
      ? 0
      : parsed.hiraganaCombinations,
    katakanaCombinations: parsed.katakanaCombinations === undefined
      ? 0
      : parsed.katakanaCombinations,
  };
  if (Object.values(scores).some(
    (value) => !Number.isInteger(value) || value < 0,
  )) {
    throw new Error("Invalid saved scores");
  }
  return scores;
}

function readLetterStats() {
  const stored = window.localStorage.getItem(STATS_STORAGE_KEY);
  if (!stored) return {};

  const parsed = JSON.parse(stored);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid saved letter statistics");
  }

  for (const [kana, counts] of Object.entries(parsed)) {
    if (
      !kana ||
      !counts ||
      !Number.isInteger(counts.correct) ||
      counts.correct < 0 ||
      !Number.isInteger(counts.incorrect) ||
      counts.incorrect < 0 ||
      (counts.timeouts !== undefined &&
        (!Number.isInteger(counts.timeouts) || counts.timeouts < 0))
    ) {
      throw new Error("Invalid saved letter statistics");
    }
  }

  return Object.fromEntries(
    Object.entries(parsed).map(([kana, counts]) => [
      kana,
      { ...counts, timeouts: counts.timeouts || 0 },
    ]),
  );
}

function App() {
  const [language, setLanguage] = useState("ru");
  const [mode, setMode] = useState("hiragana");
  const [includeCombinations, setIncludeCombinations] = useState(false);
  const [screen, setScreen] = useState("start");
  const [sortBy, setSortBy] = useState("incorrect");
  const [sortDirection, setSortDirection] = useState("desc");
  const [activeKana, setActiveKana] = useState(null);
  const [answer, setAnswer] = useState("");
  const [score, setScore] = useState(0);
  const [errors, setErrors] = useState(0);
  const [fallDuration, setFallDuration] = useState(START_DURATION);
  const [bestScores, setBestScores] = useState(EMPTY_BEST_SCORES);
  const [letterStats, setLetterStats] = useState({});
  const [sessionMistakes, setSessionMistakes] = useState([]);
  const [scoreStorageError, setScoreStorageError] = useState("");
  const [statsStorageError, setStatsStorageError] = useState("");
  const [languageStorageError, setLanguageStorageError] = useState("");
  const [feedback, setFeedback] = useState("");
  const inputRef = useRef(null);
  const previousKanaRef = useRef("");
  const nextIdRef = useRef(0);

  const nextKana = useCallback(() => {
    const kanaPool = includeCombinations
      ? [...kanaSets[mode], ...combinationSets[mode]]
      : kanaSets[mode];
    const available = kanaPool.filter(
      (item) => item.kana !== previousKanaRef.current,
    );
    const chosen = available[Math.floor(Math.random() * available.length)];
    previousKanaRef.current = chosen.kana;
    nextIdRef.current += 1;
    return { ...chosen, id: nextIdRef.current };
  }, [mode, includeCombinations]);
  const t = translations[language];

  useEffect(() => {
    try {
      setBestScores(readBestScores());
    } catch {
      setScoreStorageError("loadScoreError");
    }

    try {
      setLetterStats(readLetterStats());
    } catch {
      setStatsStorageError("loadStatsError");
    }

    try {
      const savedLanguage = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (savedLanguage === "ru" || savedLanguage === "en") {
        setLanguage(savedLanguage);
      }
    } catch {
      setLanguageStorageError("loadLanguageError");
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t.pageTitle;
    document.querySelector('meta[name="description"]')?.setAttribute(
      "content",
      t.metaDescription,
    );
  }, [language, t.pageTitle]);

  useEffect(() => {
    if (screen === "game") inputRef.current?.focus();
  }, [screen, activeKana?.id]);

  const changeLanguage = (nextLanguage) => {
    setLanguage(nextLanguage);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
      setLanguageStorageError("");
    } catch {
      setLanguageStorageError("saveLanguageError");
    }
  };

  const startGame = () => {
    previousKanaRef.current = "";
    setScore(0);
    setErrors(0);
    setSessionMistakes([]);
    setFallDuration(START_DURATION);
    setFeedback("");
    setAnswer("");
    setActiveKana(nextKana());
    setScreen("game");
  };

  const recordLetterResult = (kana, isCorrect, timedOut = false) => {
    const result = isCorrect ? "correct" : timedOut ? "timeouts" : "incorrect";
    const currentCounts = letterStats[kana] || {
      correct: 0,
      incorrect: 0,
      timeouts: 0,
    };
    const updatedStats = {
      ...letterStats,
      [kana]: {
        ...currentCounts,
        [result]: currentCounts[result] + 1,
      },
    };
    setLetterStats(updatedStats);

    try {
      window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(updatedStats));
      setStatsStorageError("");
    } catch {
      setStatsStorageError("saveStatsError");
    }
  };

  const recordMiss = (kanaId, enteredAnswer = "", timedOut = false) => {
    if (!activeKana || activeKana.id !== kanaId || screen !== "game") return;

    const missedKana = activeKana;
    const totalErrors = errors + 1;
    setErrors(totalErrors);
    setSessionMistakes((mistakes) => [
      ...mistakes,
      {
        kana: missedKana.kana,
        enteredAnswer,
        timedOut,
        expectedAnswer: missedKana.answers[0],
      },
    ]);
    recordLetterResult(missedKana.kana, false, timedOut);
    setAnswer("");
    setFeedback("missFeedback");
    if (totalErrors >= MAX_ERRORS) {
      setActiveKana(null);
      setFeedback("");
      return;
    }
    setActiveKana(nextKana());
  };

  const submitAnswer = (event) => {
    event.preventDefault();
    if (!activeKana || !answer.trim()) return;

    if (!activeKana.answers.includes(answer.trim().toLowerCase())) {
      recordMiss(activeKana.id, answer.trim());
      return;
    }

    const newScore = score + 1;
    recordLetterResult(activeKana.kana, true);
    setScore(newScore);
    setAnswer("");
    setFeedback("correctFeedback");
    setFallDuration((duration) =>
      Math.max(MIN_DURATION, Math.round((duration - SPEED_STEP) * 100) / 100),
    );
    setActiveKana(nextKana());

    const scoreKey = includeCombinations ? `${mode}Combinations` : mode;
    if (newScore > bestScores[scoreKey]) {
      const updatedScores = { ...bestScores, [scoreKey]: newScore };
      setBestScores(updatedScores);
      try {
        window.localStorage.setItem(SCORE_STORAGE_KEY, JSON.stringify(updatedScores));
        setScoreStorageError("");
      } catch {
        setScoreStorageError("saveScoreError");
      }
    }
  };

  const gameOver = errors >= MAX_ERRORS;
  const sortedLetterStats = [
    ...kanaSets.hiragana,
    ...kanaSets.katakana,
    ...combinationSets.hiragana,
    ...combinationSets.katakana,
  ]
    .map(({ kana, answers }) => ({
      kana,
      pronunciation: answers[0],
      correct: letterStats[kana]?.correct || 0,
      incorrect: letterStats[kana]?.incorrect || 0,
      timeouts: letterStats[kana]?.timeouts || 0,
    }))
    .sort((first, second) => {
      const difference = first[sortBy] - second[sortBy];
      return (sortDirection === "desc" ? -difference : difference) ||
        first.kana.localeCompare(second.kana, "ja");
    });

  const changeSort = (column) => {
    if (column === sortBy) {
      setSortDirection((direction) => direction === "desc" ? "asc" : "desc");
      return;
    }

    setSortBy(column);
    setSortDirection("desc");
  };

  const resetLetterStats = () => {
    if (!window.confirm(t.resetConfirm)) return;

    const resetStats = Object.fromEntries(
      Object.keys(letterStats).map((kana) => [
        kana,
        { correct: 0, incorrect: 0, timeouts: 0 },
      ]),
    );

    try {
      window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(resetStats));
      setLetterStats(resetStats);
      setStatsStorageError("");
    } catch {
      setStatsStorageError("resetStatsError");
    }
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <a
          className="brand"
          href="#home"
          onClick={(event) => {
            event.preventDefault();
            setScreen("start");
            setActiveKana(null);
          }}
          aria-label={t.home}
        >
          <span className="brand-mark">あ</span>
          <span>KANA<span className="brand-light">FALL</span></span>
        </a>
        <div className="language-toggle" role="group" aria-label={t.interfaceLanguage}>
          <button
            type="button"
            aria-label={t.russian}
            aria-pressed={language === "ru"}
            className={language === "ru" ? "active" : ""}
            onClick={() => changeLanguage("ru")}
          >
            RU
          </button>
          <button
            type="button"
            aria-label={t.english}
            aria-pressed={language === "en"}
            className={language === "en" ? "active" : ""}
            onClick={() => changeLanguage("en")}
          >
            EN
          </button>
        </div>
      </header>

      {languageStorageError && (
        <p className="storage-warning language-warning" role="status">
          {t[languageStorageError]}
        </p>
      )}

      {screen === "start" ? (
        <section className="start-screen">
          <div className="intro">
            <p className="intro-copy">
              {t.startDescription}
            </p>
          </div>

          <section className="mode-card" aria-labelledby="mode-title">
            <div className="card-heading">
              <div>
                <p className="eyebrow">{t.practice}</p>
                <h2 id="mode-title">{t.chooseAlphabet}</h2>
              </div>
              <span className="card-kanji" aria-hidden="true">かな</span>
            </div>

            <div className="mode-options" role="radiogroup" aria-label={t.chooseAlphabet}>
              {["hiragana", "katakana"].map((item) => {
                const scoreKey = includeCombinations ? `${item}Combinations` : item;
                return (
                  <button
                    type="button"
                    key={item}
                    className={`mode-option ${mode === item ? "selected" : ""}`}
                    role="radio"
                    aria-checked={mode === item}
                    onClick={() => setMode(item)}
                  >
                    <span className="mode-glyph">{item === "hiragana" ? "あ" : "ア"}</span>
                    <span className="mode-name">{t[item]}</span>
                    <span className="mode-record">
                      {t.best} <strong>{bestScores[scoreKey]}</strong>
                    </span>
                    <span className="mode-check" aria-hidden="true">
                      {mode === item ? "✓" : ""}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={`mode-option combination-option ${includeCombinations ? "selected" : ""}`}
              aria-pressed={includeCombinations}
              onClick={() => setIncludeCombinations((enabled) => !enabled)}
            >
              <span className="mode-glyph" aria-hidden="true">きゃ</span>
              <span className="combination-copy">
                <span className="mode-name">{t.combinations}</span>
                <span className="combination-hint">{t.combinationsHint}</span>
              </span>
              <span className="mode-check" aria-hidden="true">
                {includeCombinations ? "✓" : ""}
              </span>
            </button>

            <button type="button" className="primary-button" onClick={startGame}>
              {t.startGame}
            </button>
            <button
              type="button"
              className="stats-link-button"
              onClick={() => setScreen("stats")}
            >
              {t.statistics}
            </button>
            <p className="how-to-play">
              {t.typeRomaji} <kbd>Enter</kbd>
              <span className="separator">·</span> {t.mistakeLimit}
            </p>
            {scoreStorageError && (
              <p className="storage-warning" role="status">{t[scoreStorageError]}</p>
            )}
            {statsStorageError && (
              <p className="storage-warning" role="status">{t[statsStorageError]}</p>
            )}
          </section>
        </section>
      ) : screen === "stats" ? (
        <section className="stats-screen">
          <div className="stats-page-header">
            <button
              type="button"
              className="back-button"
              onClick={() => setScreen("start")}
            >
              <span aria-hidden="true">←</span> {t.home}
            </button>
            <div className="stats-heading-row">
              <h1>{t.statsTitle}</h1>
              <button
                type="button"
                className="reset-stats-button"
                onClick={resetLetterStats}
              >
                {t.resetStats}
              </button>
            </div>
          </div>

          {statsStorageError && (
            <p className="storage-warning" role="status">{statsStorageError}</p>
          )}

          <div className="stats-table-wrap">
            <table className="stats-table">
              <thead>
                <tr>
                  <th scope="col">{t.kana}</th>
                  {STAT_COLUMNS.map(({ key, labelKey }) => (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={sortBy === key
                        ? sortDirection === "desc" ? "descending" : "ascending"
                        : "none"}
                    >
                      <button type="button" onClick={() => changeSort(key)}>
                        {t[labelKey]}
                        <span aria-hidden="true">
                          {sortBy === key ? sortDirection === "desc" ? " ↓" : " ↑" : ""}
                        </span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedLetterStats.map((row) => (
                  <tr key={row.kana}>
                    <th scope="row">
                      <span className="stats-kana-symbol">{row.kana}</span>
                      <span className="stats-kana-pronunciation">{row.pronunciation}</span>
                    </th>
                    <td>{row.incorrect}</td>
                    <td>{row.timeouts}</td>
                    <td>{row.correct}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="game-screen">
          <div className="game-header">
            <button
              className="back-button"
              type="button"
              onClick={() => {
                setScreen("start");
                setActiveKana(null);
              }}
            >
              <span aria-hidden="true">←</span> {t.menu}
            </button>
            <div className="game-mode-label">
              <span className="game-mode-glyph">{mode === "hiragana" ? "あ" : "ア"}</span>
              {t[mode]}
            </div>
            <div className="score-pill">{t.score} <strong>{score}</strong></div>
          </div>

          <div className="game-stats">
            <div className="errors-label">{t.mistakes} <span>{errors} / {MAX_ERRORS}</span></div>
            <div className="error-dots" aria-label={t.errorsAria(errors, MAX_ERRORS)}>
              {Array.from({ length: MAX_ERRORS }, (_, index) => (
                <span key={index} className={index < errors ? "error-dot filled" : "error-dot"} />
              ))}
            </div>
            <div className="speed-label">
              {t.fallSpeed} <span>{fallDuration.toFixed(2)} {t.seconds}</span>
            </div>
          </div>

          <div
            className={`game-field ${gameOver ? "game-over-field" : ""}`}
            aria-label={t.gameField}
          >
            <span className="field-caption">{t.fallingKana}</span>

            {activeKana && !gameOver && (
              <div
                key={activeKana.id}
                className={`falling-kana ${
                  activeKana.kana.length > 1 ? "falling-kana-combination" : ""
                }`}
                style={{ "--fall-duration": `${fallDuration}s` }}
                onAnimationEnd={() => recordMiss(activeKana.id, "", true)}
                aria-live="polite"
              >
                {activeKana.kana}
              </div>
            )}

            {gameOver && (
              <div className="game-over">
                <span className="game-over-mark">{t.wellPlayed}</span>
                <h2>{t.gameOver}</h2>
                <p>{formatScore(score, language)}</p>
                <section className="session-review" aria-label={t.sessionMistakesAria}>
                  <h3>{t.sessionMistakes}</h3>
                  <ol className="mistake-list">
                    {sessionMistakes.map((mistake, index) => (
                      <li key={`${mistake.kana}-${index}`}>
                        <strong className="mistake-kana">{mistake.kana}</strong>
                        <span>
                          {mistake.enteredAnswer
                            ? t.yourAnswer(mistake.enteredAnswer)
                            : t.timedOut}
                        </span>
                        <span>{t.expectedAnswer(mistake.expectedAnswer)}</span>
                      </li>
                    ))}
                  </ol>
                </section>
                {scoreStorageError && (
                  <p className="storage-warning" role="status">{t[scoreStorageError]}</p>
                )}
                {statsStorageError && (
                  <p className="storage-warning" role="status">{t[statsStorageError]}</p>
                )}
                <button className="primary-button replay-button" type="button" onClick={startGame}>
                  {t.tryAgain}
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setScreen("start")}
                >
                  {t.chooseAnotherMode}
                </button>
              </div>
            )}
          </div>

          {!gameOver ? (
            <form className="answer-form" onSubmit={submitAnswer}>
              <label className="answer-label" htmlFor="romaji-answer">{t.answer}</label>
              <div className="answer-control">
                <input
                  ref={inputRef}
                  id="romaji-answer"
                  type="text"
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder={t.answerPlaceholder}
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  aria-label={t.enterRomaji}
                />
                <button type="submit" className="submit-button" aria-label={t.checkAnswer}>
                  ↵
                </button>
              </div>
              <div className="answer-hint">
                <span>{feedback ? t[feedback] : t.answerHint}</span>
                <span>{t.best} {bestScores[mode]}</span>
              </div>
              {statsStorageError && (
                <p className="storage-warning" role="status">{t[statsStorageError]}</p>
              )}
            </form>
          ) : null}
        </section>
      )}
    </main>
  );
}

export default App;
