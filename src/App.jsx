import React, { useCallback, useEffect, useRef, useState } from "react";
import { kanaSets, modeLabels } from "./kana.js";

const START_DURATION = 5.0;
const MIN_DURATION = 3.5;
const SPEED_STEP = 0.05;
const MAX_ERRORS = 10;
const SCORE_STORAGE_KEY = "kana-fall-best-scores";
const STATS_STORAGE_KEY = "kana-fall-letter-stats";
const STAT_COLUMNS = [
  { key: "incorrect", label: "Ошибки" },
  { key: "timeouts", label: "Не успел" },
  { key: "correct", label: "Правильно" },
];

function readBestScores() {
  const stored = window.localStorage.getItem(SCORE_STORAGE_KEY);
  if (!stored) return { hiragana: 0, katakana: 0 };

  const parsed = JSON.parse(stored);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid saved scores");
  }

  const scores = {
    hiragana: parsed.hiragana,
    katakana: parsed.katakana,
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
  const [mode, setMode] = useState("hiragana");
  const [screen, setScreen] = useState("start");
  const [sortBy, setSortBy] = useState("incorrect");
  const [sortDirection, setSortDirection] = useState("desc");
  const [activeKana, setActiveKana] = useState(null);
  const [answer, setAnswer] = useState("");
  const [score, setScore] = useState(0);
  const [errors, setErrors] = useState(0);
  const [fallDuration, setFallDuration] = useState(START_DURATION);
  const [bestScores, setBestScores] = useState({ hiragana: 0, katakana: 0 });
  const [letterStats, setLetterStats] = useState({});
  const [sessionMistakes, setSessionMistakes] = useState([]);
  const [scoreStorageError, setScoreStorageError] = useState("");
  const [statsStorageError, setStatsStorageError] = useState("");
  const [feedback, setFeedback] = useState("");
  const inputRef = useRef(null);
  const previousKanaRef = useRef("");
  const nextIdRef = useRef(0);

  const nextKana = useCallback(() => {
    const available = kanaSets[mode].filter(
      (item) => item.kana !== previousKanaRef.current,
    );
    const chosen = available[Math.floor(Math.random() * available.length)];
    previousKanaRef.current = chosen.kana;
    nextIdRef.current += 1;
    return { ...chosen, id: nextIdRef.current };
  }, [mode]);

  useEffect(() => {
    try {
      setBestScores(readBestScores());
    } catch {
      setScoreStorageError("Не удалось загрузить сохранённые рекорды.");
    }

    try {
      setLetterStats(readLetterStats());
    } catch {
      setStatsStorageError("Не удалось загрузить статистику по канам.");
    }
  }, []);

  useEffect(() => {
    if (screen === "game") inputRef.current?.focus();
  }, [screen, activeKana?.id]);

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
      setStatsStorageError("Не удалось сохранить статистику по канам.");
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
    setFeedback("Не успели — попробуйте следующую!");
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
    setFeedback("Верно!");
    setFallDuration((duration) =>
      Math.max(MIN_DURATION, Math.round((duration - SPEED_STEP) * 100) / 100),
    );
    setActiveKana(nextKana());

    if (newScore > bestScores[mode]) {
      const updatedScores = { ...bestScores, [mode]: newScore };
      setBestScores(updatedScores);
      try {
        window.localStorage.setItem(SCORE_STORAGE_KEY, JSON.stringify(updatedScores));
        setScoreStorageError("");
      } catch {
        setScoreStorageError("Не удалось сохранить рекорд в этом браузере.");
      }
    }
  };

  const gameOver = errors >= MAX_ERRORS;
  const sortedLetterStats = [...kanaSets.hiragana, ...kanaSets.katakana]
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
    if (!window.confirm("Обнулить статистику по канам? Рекорды игры останутся.")) return;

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
      setStatsStorageError("Не удалось обнулить статистику по канам.");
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
          aria-label="На главную"
        >
          <span className="brand-mark">あ</span>
          <span>KANA<span className="brand-light">FALL</span></span>
        </a>
      </header>

      {screen === "start" ? (
        <section className="start-screen">
          <div className="intro">
            <p className="intro-copy">
              Каны падают сверху — успейте вспомнить ромадзи, пока они не исчезли.
            </p>
          </div>

          <section className="mode-card" aria-labelledby="mode-title">
            <div className="card-heading">
              <div>
                <p className="eyebrow">ВАША ПРАКТИКА</p>
                <h2 id="mode-title">Выберите алфавит</h2>
              </div>
              <span className="card-kanji" aria-hidden="true">かな</span>
            </div>

            <div className="mode-options" role="radiogroup" aria-label="Алфавит">
              {["hiragana", "katakana"].map((item) => (
                <button
                  type="button"
                  key={item}
                  className={`mode-option ${mode === item ? "selected" : ""}`}
                  role="radio"
                  aria-checked={mode === item}
                  onClick={() => setMode(item)}
                >
                  <span className="mode-glyph">{item === "hiragana" ? "あ" : "ア"}</span>
                  <span className="mode-name">{modeLabels[item]}</span>
                  <span className="mode-record">
                    РЕКОРД <strong>{bestScores[item]}</strong>
                  </span>
                  <span className="mode-check" aria-hidden="true">{mode === item ? "✓" : ""}</span>
                </button>
              ))}
            </div>

            <button type="button" className="primary-button" onClick={startGame}>
              Начать игру
            </button>
            <button
              type="button"
              className="stats-link-button"
              onClick={() => setScreen("stats")}
            >
              Статистика по буквам
            </button>
            <p className="how-to-play">
              Введите ромадзи и нажмите <kbd>Enter</kbd>
              <span className="separator">·</span> 10 ошибок — конец игры
            </p>
            {scoreStorageError && (
              <p className="storage-warning" role="status">{scoreStorageError}</p>
            )}
            {statsStorageError && (
              <p className="storage-warning" role="status">{statsStorageError}</p>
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
              <span aria-hidden="true">←</span> На главную
            </button>
            <div className="stats-heading-row">
              <h1>Статистика по буквам</h1>
              <button
                type="button"
                className="reset-stats-button"
                onClick={resetLetterStats}
              >
                Сбросить статистику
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
                  <th scope="col">Кана</th>
                  {STAT_COLUMNS.map(({ key, label }) => (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={sortBy === key
                        ? sortDirection === "desc" ? "descending" : "ascending"
                        : "none"}
                    >
                      <button type="button" onClick={() => changeSort(key)}>
                        {label}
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
              <span aria-hidden="true">←</span> Меню
            </button>
            <div className="game-mode-label">
              <span className="game-mode-glyph">{mode === "hiragana" ? "あ" : "ア"}</span>
              {modeLabels[mode]}
            </div>
            <div className="score-pill">СЧЁТ <strong>{score}</strong></div>
          </div>

          <div className="game-stats">
            <div className="errors-label">ОШИБКИ <span>{errors} / {MAX_ERRORS}</span></div>
            <div className="error-dots" aria-label={`${errors} из ${MAX_ERRORS} ошибок`}>
              {Array.from({ length: MAX_ERRORS }, (_, index) => (
                <span key={index} className={index < errors ? "error-dot filled" : "error-dot"} />
              ))}
            </div>
            <div className="speed-label">ПАДЕНИЕ <span>{fallDuration.toFixed(2)} с</span></div>
          </div>

          <div
            className={`game-field ${gameOver ? "game-over-field" : ""}`}
            aria-label="Игровое поле"
          >
            <span className="field-caption">ПАДАЕТ КАНА</span>

            {activeKana && !gameOver && (
              <div
                key={activeKana.id}
                className="falling-kana"
                style={{ "--fall-duration": `${fallDuration}s` }}
                onAnimationEnd={() => recordMiss(activeKana.id, "", true)}
                aria-live="polite"
              >
                {activeKana.kana}
              </div>
            )}

            {gameOver && (
              <div className="game-over">
                <span className="game-over-mark">おつかれさま</span>
                <h2>Игра окончена</h2>
                <p>Ваш результат — <strong>{score}</strong> {score === 1 ? "очко" : "очков"}</p>
                <section className="session-review" aria-label="Ошибки игровой сессии">
                  <h3>Ошибки в этой игре</h3>
                  <ol className="mistake-list">
                    {sessionMistakes.map((mistake, index) => (
                      <li key={`${mistake.kana}-${index}`}>
                        <strong className="mistake-kana">{mistake.kana}</strong>
                        <span>
                          {mistake.enteredAnswer
                            ? `Ваш ответ: ${mistake.enteredAnswer}`
                            : "Время вышло"}
                        </span>
                        <span>Правильно: <strong>{mistake.expectedAnswer}</strong></span>
                      </li>
                    ))}
                  </ol>
                </section>
                {scoreStorageError && (
                  <p className="storage-warning" role="status">{scoreStorageError}</p>
                )}
                {statsStorageError && (
                  <p className="storage-warning" role="status">{statsStorageError}</p>
                )}
                <button className="primary-button replay-button" type="button" onClick={startGame}>
                  Ещё раз
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setScreen("start")}
                >
                  Выбрать другой режим
                </button>
              </div>
            )}
          </div>

          {!gameOver ? (
            <form className="answer-form" onSubmit={submitAnswer}>
              <label className="answer-label" htmlFor="romaji-answer">ВАШ ОТВЕТ</label>
              <div className="answer-control">
                <input
                  ref={inputRef}
                  id="romaji-answer"
                  type="text"
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder="Например, ro"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  aria-label="Введите ромадзи"
                />
                <button type="submit" className="submit-button" aria-label="Проверить ответ">
                  ↵
                </button>
              </div>
              <div className="answer-hint">
                <span>{feedback || "Введите ромадзи и нажмите Enter"}</span>
                <span>РЕКОРД {bestScores[mode]}</span>
              </div>
              {statsStorageError && (
                <p className="storage-warning" role="status">{statsStorageError}</p>
              )}
            </form>
          ) : null}
        </section>
      )}
    </main>
  );
}

export default App;
