# Word Suggestion System (Trie | Data Structures)

A full-stack portfolio application demonstrating a **Core Java Trie (Prefix Tree)** data structure exposed via a zero-dependency **JDK `HttpServer` REST API** and paired with a dark-themed **React (Create React App)** frontend featuring live prefix highlighting and an interactive Trie visualization.

The original Core Java console application ([`Main.java`](src/Main.java)) remains fully functional alongside the web application.

- **Repository:** https://github.com/kowsikkk/WordSuggestionSystem
- **Frontend (Vercel):** https://word-trie-kk.vercel.app
- **Backend API (Render):** https://wordsuggestionsystem.onrender.com
- **Hosting target:** Render Free (Java Docker backend) + Vercel Free (React CRA frontend) — **$0 total budget**

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Core Algorithm | Pure Java Trie (`Trie.java`, `TrieNode.java`) |
| Console App | `Main.java` (preserved & cross-platform safe) |
| Backend API | Core Java with `com.sun.net.httpserver.HttpServer` (no Spring Boot, no external JARs) |
| Persistence | CSV dataset (`words.csv`) + Java serialized Trie (`trie.dat`) + SHA-256 sidecar (`trie.dat.sha256`) |
| Frontend | React.js 18 with Create React App (`react-scripts` 5.0.1), JavaScript, CSS, Fetch API |
| Theme | Permanent dark theme (`#181A1B` / `#232627` / `#65B4A7` / `#E8E9E9` / `#373B3D`) |

---

## Architecture

```
WordSuggestionSystem/
├── src/
│   ├── Main.java              # Original interactive console app
│   ├── Trie.java              # Serializable Trie data structure (core algorithm)
│   ├── TrieNode.java          # Serializable Trie node (HashMap<Character, TrieNode>)
│   ├── CSVLoader.java         # UTF-8 line-based CSV loader (try-with-resources)
│   ├── TrieSerializer.java    # Safe serialization/deserialization with ObjectInputFilter
│   ├── TrieManager.java       # SHA-256 checksum validation, startup caching & metrics
│   ├── JsonUtil.java          # Lightweight zero-dependency JSON serializer
│   ├── ApiServer.java         # JDK HttpServer REST API with CORS & validation
│   ├── words.csv              # 7,781 unique normalized English words
│   ├── trie.dat               # Pre-built serialized Trie binary
│   └── trie.dat.sha256        # SHA-256 checksum matching words.csv
├── reactapp/
│   ├── public/index.html
│   ├── src/
│   │   ├── components/
│   │   │   ├── Header.js
│   │   │   ├── StatsGrid.js
│   │   │   ├── SearchPanel.js
│   │   │   └── TrieVisualizer.js
│   │   ├── hooks/useDebounce.js
│   │   ├── services/api.js
│   │   ├── App.js
│   │   ├── App.css
│   │   ├── index.js
│   │   └── index.css
│   ├── .env.example
│   └── package.json
├── tests/
│   └── BackendTestSuite.java  # Automated Java Trie, checksum & REST API tests
├── Dockerfile                 # Multi-stage JDK 17 -> JRE 17 container for Render Free
├── .dockerignore
├── .gitignore
└── README.md
```

---

## How the Trie Algorithm Works

A **Trie (prefix tree)** stores words character-by-character along root-to-node paths:

- **Insert (`insert(word)`):** Lowercases the word and walks/creates child nodes in each node's `HashMap<Character, TrieNode>`, marking the final node `isEndOfWord = true`. Time complexity: **$O(L)$** where $L$ is word length.
- **Prefix Lookup (`getSuggestions(prefix)`):** Traverses from `root` along each character of the normalized prefix in **$O(L)$**, then performs a depth-first traversal (`collectWords`) over the matching subtree to collect all complete words. Time complexity: **$O(L + M)$** where $M$ is total characters across matching words.
- **Thread Safety:** In `ApiServer`, the `Trie` is initialized exactly once during startup before the HTTP server starts accepting traffic and is treated as read-only afterwards. Concurrent requests safely read the published `Trie` instance in parallel via a fixed thread pool.

---

## Serialization, Deserialization & Checksum Validation

1. On startup, `TrieManager` computes the **SHA-256 checksum** of `words.csv`.
2. It checks whether `trie.dat` and its companion `trie.dat.sha256` file exist and whether the stored checksum matches the current `words.csv` checksum.
3. If valid and matching, `TrieSerializer.loadTrie` deserializes `trie.dat` using an explicit **`ObjectInputFilter` allow-list** (only `Trie`, `TrieNode`, `HashMap`, `Character`, `Number`, `Object`, and arrays are permitted; nesting depth is capped at 100).
4. If `trie.dat` is missing, outdated (CSV changed), missing its checksum file, or fails deserialization, `TrieManager` automatically rebuilds the Trie from `words.csv`, re-serializes `trie.dat`, updates `trie.dat.sha256`, and records the initialization method as `CSV Build` (otherwise `Deserialization`).

> **Performance note:** On 7,781 words (25,641 Trie nodes), standard Java `ObjectInputStream` deserialization reconstructs thousands of `TrieNode` + `HashMap` instances via reflection, so startup time for `Deserialization` can be comparable to or slightly slower than `CSV Build`. Real measured startup timings are surfaced directly in `/api/stats` and the UI.

---

## Compatibility Fixes Made to Original Classes

All original classes and method signatures were preserved:
- `TrieNode.java` — **unchanged**.
- `Trie.java` — original `insert`, `getSuggestions`, `collectWords`, and `serialVersionUID = 1L` preserved. Added read-only helpers: `findNode(String)`, `getRoot()`, `countWords()`, `countNodes()`.
- `CSVLoader.java` — same `loadWords(String, Trie)` signature; switched to `try-with-resources` with explicit `UTF-8` decoding to prevent stream leaks across Windows and Linux.
- `TrieSerializer.java` — same `saveTrie` / `loadTrie` signatures; switched to `try-with-resources` and added an `ObjectInputFilter` allow-list for safe deserialization.
- `Main.java` — console workflow preserved; replaced Windows-only `"src\\..."` paths with cross-platform `Paths`, added `try-with-resources` for `Scanner`, reused `TrieManager`, and sorted printed suggestions alphabetically.

---

## Dataset Source & License

- **Base Source:** [Electronic Frontier Foundation (EFF) Large Wordlist](https://www.eff.org/dice) (`eff_large_wordlist.txt`, designed by Joseph Bonneau, 2016)
- **License:** Creative Commons Attribution 4.0 International (**CC BY 4.0**, per https://www.eff.org/copyright) — free to share, adapt, and use with attribution to the Electronic Frontier Foundation. See [DATASET_LICENSE.md](DATASET_LICENSE.md) for full attribution, license verification notes, and modification details.
- **Preserved Original Words:** All 13 original words from the repository's initial `words.csv` (`apple`, `application`, `apply`, `banana`, `bat`, `ball`, `cat`, `car`, `care`, `dog`, `door`, `doctor`, `elephant`).
- **Processing Summary:**
  - Raw EFF entries: `7,776`
  - Original project words: `13`
  - Non-alphabetic / hyphenated entries removed: `4` (`drop-down`, `felt-tip`, `t-shirt`, `yo-yo`)
  - Duplicates removed (already in original list): `4` (`apple`, `apply`, `banana`, `elephant`)
  - **Final unique normalized lowercase words:** **`7,781`** (`25,641` Trie nodes)
  - Future dataset expansions only require updating `src/words.csv` (one word per line); checksum validation automatically rebuilds `trie.dat`.

---

## REST API Reference

Base URL (local): `http://localhost:8080`
Base URL (production): `https://wordsuggestionsystem.onrender.com`

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Lightweight liveness check (`status: "UP"`, service name, uptime) |
| `GET` | `/health/ready` | Trie readiness check (`200 READY` once initialized, `503 NOT_READY` otherwise) |
| `GET` | `/api/health` | Server health, status, readiness, uptime, word count, initialization method |
| `GET` | `/api/stats` | Dataset size, Trie node count, init method, init time, SHA-256 checksum, limits, source/license |
| `GET` | `/api/suggestions?prefix=app&limit=50` | Sorted prefix matches with exact `totalMatches`, limited `suggestions` (`1`–`100`), `truncated`, and actual execution time |
| `GET` | `/api/trie?prefix=app&depth=3&maxNodes=45` | Traversed path from `root` plus bounded subtree (`depth`: `1`–`5`, `maxNodes`: `1`–`80`) for interactive visualization |

**Validation & Security:**
- `prefix` allows English letters only (`^[a-zA-Z]*$`), max `64` characters; invalid inputs return `400 Bad Request`.
- Only `GET` and `OPTIONS` are accepted (`405 Method Not Allowed` otherwise).
- Restricted CORS: explicitly allows `http://localhost:3000`, `http://127.0.0.1:3000`, `https://word-trie-kk.vercel.app`, and any additional comma-separated origins in `ALLOWED_ORIGINS`. Wildcards (`*`) are ignored.
- Never accepts or deserializes user-provided files.

---

## Local Setup & Running

### 1. Compile & Run the Original Console App

```bash
cd WordSuggestionSystem
javac -encoding UTF-8 -d out/production/WordSuggestionSystem src/*.java
java -cp out/production/WordSuggestionSystem Main
```

### 2. Run the Java REST API Backend

```bash
cd WordSuggestionSystem
javac -encoding UTF-8 -d out/production/WordSuggestionSystem src/*.java
java -cp out/production/WordSuggestionSystem ApiServer
```

Optional environment variables:
- `PORT` (default: `8080`)
- `ALLOWED_ORIGINS` (optional comma-separated extra URLs in addition to the built-in localhost and production Vercel origins, e.g., `https://your-preview.vercel.app`)
- `WORDS_CSV_PATH` (default: `src/words.csv`)
- `TRIE_DATA_PATH` (default: `src/trie.dat`)
- `PERSIST_TRIE` (`true` by default; set `false` for read-only containers)

### 3. Run the React Frontend (Create React App)

```bash
cd WordSuggestionSystem/reactapp
cp .env.example .env
npm install
npm start
```

- Frontend dev server: `http://localhost:3000`
- Backend API server: `http://localhost:8080`

### 4. Production Build (Frontend)

```bash
cd WordSuggestionSystem/reactapp
npm run build
```

Outputs static assets to `reactapp/build/`.

### 5. Run the Java Backend Test Suite

```bash
cd WordSuggestionSystem
javac -encoding UTF-8 -d out/production/WordSuggestionSystem src/*.java
javac -encoding UTF-8 -cp out/production/WordSuggestionSystem -d out/tests tests/BackendTestSuite.java
java -cp "out/production/WordSuggestionSystem:out/tests" BackendTestSuite
```

*(On Windows PowerShell/CMD, use `;` instead of `:` in `-cp`.)*

---

## Deployment Guide ($0 Free Tier)

### Backend — Render Free (Docker)

1. Push the repository to GitHub.
2. In [Render](https://render.com/), create a **New Web Service** connected to `kowsikkk/WordSuggestionSystem`.
3. Select **Docker** as the environment (uses the root `Dockerfile`) and choose the **Free** instance plan.
4. Set environment variables:
   - `ALLOWED_ORIGINS`: `https://word-trie-kk.vercel.app` (also explicitly allowed by default alongside localhost origins; add any extra preview/custom origins here)
   - `PERSIST_TRIE`: `false` (no persistent disk required; trusted `words.csv`, `trie.dat`, and `trie.dat.sha256` are bundled inside the image)
5. Render automatically supplies `PORT` and routes traffic to `0.0.0.0:$PORT`.
6. Verify with `GET https://wordsuggestionsystem.onrender.com/api/health` (and `/health`, `/health/ready`).

### Frontend — Vercel Free (Create React App)

1. In [Vercel](https://vercel.com/), import `kowsikkk/WordSuggestionSystem`.
2. Set **Root Directory** to `reactapp`.
3. Select **Create React App** framework preset (`npm run build`, output directory `build`).
4. Add environment variable:
   - `REACT_APP_API_URL`: `https://wordsuggestionsystem.onrender.com` (no trailing slash)
5. Deploy. Once live, add any new Vercel domain to `ALLOWED_ORIGINS` on Render and redeploy the backend.

---

## Known Limitations

- `react-scripts` 5.0.1 (Create React App) is officially deprecated/unmaintained upstream and carries transitive dev-dependency audit notices typical of CRA 5. It is used here as explicitly required; production builds output static HTML/CSS/JS with no Node server exposed.
- Render Free instances spin down after inactivity, so the first request after idle may incur a brief cold-start delay.
- `words.csv` is loaded as one word per line (ASCII English letters `a-z`); non-English characters and multi-word phrases are not supported in prefix search.
