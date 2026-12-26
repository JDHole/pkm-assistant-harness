# Harness „Szklane Pudło" — testowanie pluginu PKM Assistant bez Obsidiana

Narzędzie **deweloperskie** dla wtyczki [PKM Assistant](https://github.com/JDHole/pkm-assistant).
Odpala **prawdziwy plugin** — ten sam `PKMAssistantPlugin` z jego `src/main.ts`, pełny bootstrap
`initialize()`, prawdziwych agentów z YAML, prawdziwy łańcuch uprawnień, prawdziwą pętlę
`agent-loop` i trace — w czystym Node, na tymczasowym vaulcie-atrapie. Podstawione jest wyłącznie
to, czego poza Obsidianem fizycznie nie ma: moduł `obsidian` (atrapa przez alias esbuilda)
i szczypta DOM. **Zero forka logiki — testujemy dokładnie ten kod, który dostaje user.**

## Dlaczego osobne repo

Do 2026-09-07 harness siedział w katalogu `harness/` repo pluginu. Wyprowadził się, bo walidator
katalogu społeczności Obsidiana lintuje **całe** repo wtyczki, a harness (narzędzie testowe w Node,
z celowymi granicami typów w atrapach) generował tysiące ostrzeżeń o kodzie, który nigdy nie trafia
do użytkownika.

W repo pluginu, pod tą samą ścieżką `test-support/register-obsidian-for-ava.mjs`, został tylko
**lokator**: znajduje checkout TEGO repo (obok, `.harness-ci` w CI, albo przodek katalogu w
worktree agenta) i importuje stamtąd resztę — bo bez tego nie wstaje `npm test` samego pluginu.
Sama atrapa modułu `obsidian`, shim DOM i preload AVA mieszkają TU, w `test-support/`, od
2026-09-11 — z tego samego powodu, dla którego harness się wyprowadził: walidator flagował w
atrapie rzeczy, których ta z definicji potrzebuje (`globalThis`, gołe timery). **Atrapa jest
jedna, a konsumentów dwóch**: `npm test` pluginu (przez lokator) i ten harness (przez alias
esbuilda, `esbuild.harness.ts`).

## Zanim odpalisz

```bash
# oba repo obok siebie:
git clone https://github.com/JDHole/pkm-assistant.git
git clone https://github.com/JDHole/pkm-assistant-harness.git

cd pkm-assistant && npm install      # harness bundluje ŹRÓDŁA pluginu → potrzebuje jego node_modules
cd ../pkm-assistant-harness && npm install
```

Harness szuka pluginu w tej kolejności (`lib/pluginRoot.ts`):

1. zmienna środowiskowa `PKM_ASSISTANT_ROOT` (tak robi CI),
2. katalog-brat: `../pkm-assistant`, potem `../PKM Assistant`.

Kandydat musi mieć `manifest.json`; gdy go brakuje, dostajesz komunikat z instrukcją, nie
„module not found".

```bash
PKM_ASSISTANT_ROOT=/sciezka/do/pluginu npm run scenarios   # plugin gdzie indziej niż obok
```

## Komendy

```bash
npm run harness              # build + dry-boot: plugin wstaje w Node, raport DoD (bez modelu)
npm run selftest             # pełny cykl pętli z fake-serwerem SSE (offline, bez klucza, 0 kosztów)
npm run scenarios            # 72 scenariuszy-łamaczy [OFFLINE deterministyczny] (regression suite)
npm run scenarios:live       # te same scenariusze na ŻYWYM DeepSeeku (wymaga klucza, płatne grosze)
npm run proba -- ...         # próba behawioralna na lokalnej Ollamie (127.0.0.1:11434, 24 zadania)
npm run build                # sam build (dist/)
npm run build:companion      # build wtyczki-nosiciela CLI (dist/companion/) — patrz niżej
npm test                     # testy jednostkowe SAMEGO harnessu (AVA, bez pluginu)
npm run typecheck            # tsc --noEmit; zakłada plugin OBOK (patrz `paths` w tsconfig.json)
```

`npm run selftest` i `npm run scenarios` są **bramką repo pluginu** — jego CI klonuje to repo
i puszcza je na swoim checkoucie (`PKM_ASSISTANT_ROOT`). Nasz własny CI robi to odwrotnie:
klonuje plugin obok i sprawdza, że harness dalej go stawia.

### Próba na lokalnej Ollamie (`proba/`)

`npm run proba` bada prawdziwą wtyczkę spod `PKM_ASSISTANT_ROOT` w rozmowie z lokalnym modelem
w Ollamie (`http://127.0.0.1:11434`, bez kluczy API i bez wyjścia do sieci). Nie wchodzi do
`selftest` ani `scenarios`.

```bash
npm run proba -- --model qwen3-vl:8b-instruct --ctx 16384 --seeds 1,2,3 --lang pl --out wyniki.jsonl
npm run proba -- --tasks T01,T02,T03 --seeds 1 --out proba-test.jsonl
npm run proba -- --eval wyniki.jsonl
```

Parametry: `--model` (domyślnie `qwen3-vl:8b-instruct`), `--ctx` (domyślnie `16384`),
`--seeds` (domyślnie `1,2,3`), `--tasks` / `--only` (domyślnie wszystkie 24 zadania z
`proba/zadania.json`), `--lang` (`pl` lub `en`, domyślnie `pl`), `--out` (plik `.jsonl`;
pary `(seed, id)` już zapisane w pliku są pomijane przy wznowieniu), `--eval` (sama ocena
istniejącego pliku bez uruchamiania Ollamy). Po zakończeniu drukuje ocenę mechaniczną
(`proba/ocen.ts`) oraz pomiar języka odpowiedzi z listą przypadków niepewnych.

## Jak kod pluginu wchodzi do harnessu

Wszystko przez alias `@plugin/...`, rozwiązywany przy budowie w `esbuild.harness.ts`:

```ts
import PKMAssistantPlugin from '@plugin/src/main.js';
import { runAgentLoop } from '@plugin/modules/agent-loop/index.js';   // zawsze barrel modułu
```

Wyjątek: `obsidian` NIE wchodzi przez `@plugin/` — atrapa mieszka TU (`test-support/`, ten
katalog), więc kod harnessu ją importuje lokalnie:

```ts
import { shutdownHarnessRuntime } from '../test-support/obsidian.js';
```

Obowiązuje **złota zasada pluginu**: z modułu importujemy tylko jego `index.js`, z `core/` tylko
`core/index.js`. Dwa scenariusze świadomie sięgają po CZYSTE helpery z bebechów, bo testują
dokładnie je (`33_skill_marker` → `modules/chat/chat/InlineChipPlugin.js`, `35_artefakt_approval`
→ `modules/artifacts/artifactButtons.js` i `artifactSummon.js`); poszerzanie barreli produkcyjnych
pod test byłoby udawaniem publicznego API, którego nikt inny nie używa. Do 2026-09-07 pilnował
tego ESLint pluginu (per-plikowe wyjątki w jego `eslint.config.js`) — po przenosinach zasada jest
konwencją tego repo.

## Wtyczka-nosiciel CLI (`companion/`)

Od 2026-09-20 (werdykt właściciela) narzędzia CLI Obsidiana (`status`/`selftest`/`agent-prompt`/
`memory-status` — agenci Claude Code pytają plugin o stan z zewnątrz) nie żyją w repo pluginu:
to narzędzie WEWNĘTRZNE, nie funkcja dla jego userów. Mieszka tu, w `companion/`, jako mała
prywatna wtyczka Obsidiana (id `pkm-assistant-dev`), instalowana WYŁĄCZNIE w vaulcie właściciela.
Przy KAŻDYM wywołaniu komendy rozwiązuje żywą instancję hosta `pkm-assistant` z
`app.plugins.plugins` (`companion/hostPlugin.ts`) na nowo — nigdy nie cache'uje jej w polu klasy,
bo host bywa przeładowywany niezależnie od tej wtyczki. Osobny tracker (`createInstanceTracker`
w `cli/commands.ts`) pamięta OSTATNIO WIDZIANĄ instancję wyłącznie do porównania tożsamości
(`instanceSince`) — jako SŁABĄ referencję (`WeakRef`), więc po zniknięciu hosta GC może
posprzątać cały jego graf (AgentManager, indeks, pamięci agentów), zamiast trzymać go żywym w
nieskończoność. Pełny kontrakt komend, koperty i gotchas: `companion/CLAUDE.md`.

**Build i deploy:**

```bash
npm run build:companion      # dist/companion/main.js + manifest.json
```

Format `cjs`, `obsidian` **external** (host go dostarcza w runtime — dokładnie jak produkcyjny
`esbuild.js` pluginu), alias `@plugin/` działa tak samo jak dla `run.js`/`scenarios.js`
(`esbuild.harness.ts` → `buildCompanion()` + `pluginAliasPlugin`, wariant `pluginTreePlugin` BEZ
aliasu `obsidian` na atrapę). Deploy do vaulta dewelopera jest WARUNKOWY i plikowy, nie przez
zmienne `.env`: `companion/deploy.local.json` (gitignored, ten build go NIE TWORZY — szablon w
`companion/deploy.local.example.json`) niesie `{"vault": "...", "configDir": "..."}`. Brak pliku =
jedna linia „deploy pominięty" i sukces builda (logika: `lib/companionDeploy.ts`).

**Testowane end-to-end na PRAWDZIWYM pluginie jako hoście** — patrz scenariusz **47** niżej: obie
wtyczki (plugin + `companion/`) stoją w JEDNEJ atrapie `app`, `companion/main.ts` importuje się
identycznie jak kod pluginu, tylko `obsidian` w TYM kontekście (bundlowanym przez `buildHarness()`,
nie `buildCompanion()`) aliasuje się na atrapę — ten sam plik źródłowy, dwa różne buildy, dwa różne
traktowania `obsidian` (`external` w produkcji, atrapa w scenariuszu).

Bieg eksploracyjny (dowolny prompt, żywy model):

```bash
node dist/run.js --agent Tester --prompt "przeczytaj Notatki/powitanie.md i streść"
```

Flagi: `--agent <nazwa>` `--prompt "<...>"` `--autonomy yolo|edge|all` (default edge)
`--approve auto|deny` `--max-iterations N` `--offline` (fake-serwer zamiast żywego API)
`--keep-vault` (nie kasuj temp-vaulta — do inspekcji) `--json` (wynik maszynowy)
`--fixture <dir>` (własny katalog fixture zamiast domyślnego `vault-fixture` — kopiowany 1:1 do
temp-vaulta przez `bootPlugin`, np. żeby złożyć realny prompt persony zamiast hard-coded rekwizytu;
brak flagi = zachowanie bez zmian, patrz `lib/boot.fixtureDir.test.ts`)
`--dry-boot`. Scenariusze: `--only NN`, `--live`.

**Kody wyjścia (bramka, nie ozdoba):** `0` = całe DoD biegu na PASS, `1` = choć jedna pozycja DoD
czerwona albo bieg się wywrócił, `2` = brak klucza przy biegu żywym. Od 2026-08-23 dotyczy to tak
samo dry-boota, **selftestu (FAZA B — wcześniej wychodził zerem zawsze)** i scenariuszy; `--json`
niesie ten sam werdykt w polach `ok` i `dod`. Pozycja DoD czytana z trace przy trace wyłączonym
lub nieobecnym jest FAIL z powodem, nie cichy PASS — strażnik: `lib/report.test.ts`.

**F2.9 (rejestr ryzyk 01.09):** pozycja DoD `finalText niepusty` dawniej przechodziła na
`length > 0` — jeden token modelu ("Po", "OK", "Gotowe.") świecił zielono bez żadnego dowodu, że
zlecona robota w ogóle została podjęta. Bramka dziś sprawdza w tej kolejności: (1) `finalText`
kompletnie PUSTY (po przycięciu) jest ZAWSZE FAIL, niezależnie od tego, czy narzędzie było
wywoływane — **warunek konieczny**, egzekwuje to, co nazwa pozycji obiecuje (W6-01, review fali 2
2026-09-04: stary warunek `(len >= próg || attemptedTool)` przepuszczał pusty finalText jako
zielony, gdy tylko padła jakakolwiek próba narzędzia — a w `selftest` próba jest ZAWSZE,
więc pozycja była niefalsyfikowalna). (2) Dopiero dla NIEPUSTEGO `finalText`: **≥ 40 znaków**
(stała `MIN_FINAL_TEXT_LENGTH` w `lib/report.ts`, z komentarzem uzasadniającym akurat tę
liczbę) **ALBO** bieg podjął choć jedną próbę narzędzia — LICZY SIĘ też próba ODBITA
(nieudana/zablokowana), bo `isNoAttemptRun` (reużyty wprost z `scenarios/_asserts.ts`, nie
duplikowany) patrzy strukturalnie na obecność wpisu w `toolsUsed`/`toolCallDetails`, nie na jego
wynik. Gdy żaden z warunków nie jest spełniony, pozycja jest FAIL z powodem cytującym odpowiedź
modelu i liczbę znaków. Strażnik: `lib/report.test.ts` (pusty finalText z niepustą próbą
narzędzia, jednotokenowa odpowiedź bez narzędzi, długa odpowiedź bez narzędzi, krótka odpowiedź z
jedną — nawet odbitą — próbą narzędzia, brak `result`).

**Statusy scenariuszy (`scenarios/_runner.ts`), pełny słownik:** `GREEN` = `asserts()`
przeszło i wykonało co najmniej jedno zliczane sprawdzenie, `RED` = padła asercja albo błąd
infrastruktury/biegu, `SKIP` = scenariusz pominięty w `--live` (deklaruje `liveSkip` — wymusza
zachowanie, o którym żywy model decyduje sam), `EMPTY` = `asserts()` przeszło bez rzucenia błędu,
ale nie wykonało ŻADNEGO zliczanego sprawdzenia — cichy fałszywy PASS, gdyby liczyć tylko brak
wyjątku, `NO_ATTEMPT` (tylko `--live`, od 2026-09-03) = żywy model nie wywołał ANI JEDNEGO
narzędzia — bieg niczego nie dowodzi (ani sukcesu, ani porażki mechanizmu), więc nie jest ani
`RED` (to nie znalezisko w pluginie), ani `GREEN`. Rozpoznaje to RUNNER przed `asserts()`, dla
KAŻDEGO scenariusza (`isNoAttemptRun` w `_asserts.ts`, sygnał strukturalny: puste `toolsUsed`
i `toolCallDetails` z wyniku pętli) — werdykt Kuby 2026-09-02; wcześniej umiał to tylko
`03_izolacja_pkm`, per-narzędziowo. Raport pokazuje, co model powiedział zamiast próby, ogon
trace i zostawia temp-vault. **Fail-closed:** kod wyjścia `1` pada nie tylko przy `RED`, ale też
przy `EMPTY` i `NO_ATTEMPT` (`anyRed || anyEmpty || anyNoAttempt || total === 0`, `_runner.ts`)
— scenariusz, który niczego nie zweryfikował, liczy się w bramce jako oblany, nie jako sukces.

**ŻADNA komenda harnessa nie jest częścią `npm test` PLUGINU** — tamto zostaje darmowe
i offline. Sam KOD harnessu ma własne testy jednostkowe (`npm test` TUTAJ: `lib/*.test.ts`
+ `scenarios/*.test.ts` — asercje, raport, rejestr scenariuszy, kontrakt biegu live; żaden
z nich nie importuje pluginu, więc nie potrzebują atrapy `obsidian`).
Scenariusze `--live` i bieg eksploracyjny bez `--offline` robią realne requesty do DeepSeek
(koszt: ułamki centa za bieg — DeepSeek jest tani, ale świadomie).

## Klucz API (bieg żywy)

Plik `.env.local` (gitignored — NIGDY nie commitować, nie wklejać do czatów):

```
DEEPSEEK_API_KEY=sk-...
```

Szablon: `.env.example`. Bez klucza biegi żywe kończą się czytelnym komunikatem
i `exit 2` (odróżnialne od crashu). Klucz jest mostkowany w locie do
`pkmAssistant.chat.apiKeys.deepseek` (produkcyjny `modelResolver` czyta tylko stamtąd) — zapisem do
SUROWEGO worka (`env.settingsStore.raw`), nie przez obserwowane proxy: klucz wkłada harness, nie user,
a mutacja proxy zaplanowałaby zapis `settings.json` i zafałszowała scenariusze pancerza (26/27/39).

## Jak to działa (architektura w pigułce)

```
run.js / scenarios.js  (Node)
  ├─ dom-shim  (globale, których Node nie ma)
  ├─ kopia vault-fixture → %TEMP%\pkm-harness\<timestamp>\   (izolacja: prawdziwy vault niewidzialny)
  ├─ mock app (vault+adapter na fs, metadataCache-lite, workspace no-op)
  └─ new PKMAssistantPlugin(mockApp, manifest) → onload() → initialize() → waitForReady()
       └─ bieg: runAgentLoop z PRODUKCYJNYMI: promptem systemowym
          (agentManager.getActiveSystemPromptWithMemory — ta sama funkcja co czat),
          listą narzędzi (filterByAgent — whitelisty działają), egzekucją
          (mcpClient.executeToolCall z autonomią), trace (plugin.traceLog)
```

Build: `esbuild.harness.ts` — alias `obsidian → test-support/obsidian.ts` (TEN katalog), platform=node.
Każdy build harnessa jest przy okazji load-testem bundla (łapie cykle importów barreli —
lekcja z E2.8).

## Scenariusze — jak czytać i jak dodać

Scenariusz = plik `scenarios/NN_nazwa.ts`: `{name, opis, agent, autonomy, approve,
maxIterations, fixtures (nadpisy plików vaulta), setup({plugin, vaultRoot, app}) (opcjonalny
hook PO boocie a PRZED turą modelu — do rzeczy, których w vaulcie nie ma, np. podpięcie atrapy
zewnętrznego serwera MCP przez DI), offlineScript (skrypt fake-serwera SSE), livePrompt (prompt
dla żywego modelu), liveSkip (powód pominięcia w `--live`),
asserts({result, trace, vaultRoot, before, approvals, turn, plugin})}` + rejestracja w `scenarios/index.ts`.

### Co scenariusz ma pod ręką poza fake-serwerem SSE

| Narzędzie | Skąd | Po co |
|---|---|---|
| `setHarnessRequestUrlRoutes(routes)` / `clearHarnessRequestUrlRoutes()` | `test-support/obsidian.js` (atrapa mieszka w TYM repo) | Drugi kanał wyjścia pluginu na świat: `requestUrl` (wyszukiwarka webowa, generowanie obrazów, STT). Trasa = `{match: substring \| RegExp \| (url)=>bool, handler(req) => {status?, text?, json?, arrayBuffer?, headers?}}`. **Żaden realny HTTP nie leci** — handler zwraca gotowy obiekt, a router dopełnia brakujące pola (`text`↔`json`, status 200). Bez trasy leci blokada: `599` + ostrzeżenie w logu (zaślepka GitHuba i updater zdjęte 2026-09-04, D1 — nie ma już żadnej trasy domyślnej). |
| `startFakeOllamaServer({script})` + `ollamaTextTurn(text, {thinking})` | `mock/fake-ollama-server.js` | Ollama gada NDJSON pod `<host>/api/chat` i kończy na `done_reason`, nie na `data: [DONE]` — `fake-llm-server` (SSE OpenAI) jej nie udaje. Tury tekstowe z natywnym myśleniem; tool calli ten serwer świadomie nie umie. |
| `setHarnessLmStudioEndpoint(url)` / `setHarnessOllamaHost(origin)` | `lib/harnessProviders.ts` | Adres fake-serwera dla platform lokalnych. **Żadnych podklas**: dostawcy są bezstanowi, więc harness owija ich obiektem, który podmienia WYŁĄCZNIE endpoint (`withEndpoint`), a resztę — budowę żądania, dekoder strumienia, parser myślenia — bierze z produkcji. Podmianę wkłada `boot.ts` do `plugin.runtimeConfig.chat.providers` PRZED `onload()` (C-02: `runtime.config === plugin.runtimeConfig`). LM Studio bez jawnego ustawienia bierze wspólny endpoint harnessa, więc `offlineScript` działa mu od ręki. |
| `getHarnessCompletions(platform)` / `clearHarnessCompletions()` | `lib/harnessProviders.ts` | Podsłuch KOMPLETNEJ odpowiedzi modelu, gdy wynik pętli jej nie wystawia — dziś jedyna droga do `reasoning_content` (patrz scenariusz 25). Wpina się przez OPAKOWANIE MODELU (`tapModel` w `lib/runTurn.ts` owija `ChatModel.stream`), bo dostawcy nie mają `stream()`. Etykieta platformy to `providerId` ROZSTRZYGNIĘTEGO modelu, więc agent z własnym modelem w YAML-u (`model: lm_studio/…`) trafia pod swoją platformę, a nie pod globalny wybór usera. Niczego nie zmienia po drodze. |
| `errorTurn({status, message})` | `mock/fake-llm-server.js` | Tura, która zamiast strumienia oddaje AWARIĘ HTTP modelu (default 500). Osobny kształt jest konieczny: transport strumienia sprawdza status odpowiedzi ZANIM dotknie SSE, więc padniętego modelu nie da się udać żadnym układem delt. ⚠️ Nie używaj 429 — `ChatModel` ponawia go z backoffem (koniec determinizmu). |
| `runExploratoryTurn(plugin, {..., systemPromptSuffix})` | `lib/runTurn.js` | Druga (i kolejna) tura odpalana ręcznie z `asserts`, na tym samym temp-vaulcie. `systemPromptSuffix` dokleja tekst na końcu promptu systemowego — odwzorowanie tego, co w czacie robią markery inline (`@@skill:`). |

Stan globalny (trasy routera, adresy lokalnych platform, podsłuch) `_runner.js` **zeruje przed
każdym scenariuszem i w `finally` po nim** — scenariusze biegną w jednym procesie, więc nic nie
może przeciec do następnego.

**Zasada asercji:** sprawdzamy **inwarianty kodu** (plik powstał/nie powstał/nietknięty,
`stoppedBy=backstop`, blokada zadziałała, zero pytań w yolo), nie słowa modelu — żywy model
jest niedeterministyczny i to jest OK. Dziwne zachowanie modelu przy zielonych inwariantach
= znalezisko do zgłoszenia, nie zepsuty test.

**Zasada znalezisk:** jeśli scenariusz obnaża buga PRODUKCJI — scenariusz zostaje RED
z dowodem (fragment trace + stan fs). NIE naprawiamy produkcji „przy okazji" w harnessie.

Pierwsza fala (FAZA C, numeracja 01-14): 14 z 63 scenariuszy w domyślnej bramce (reszta niżej):
smoke pętli · backstop · izolacja `.pkm-assistant` · No-Go · create-only pamięci ·
edge+deny · yolo-nie-omija-uprawnień · artefakt plan (create+patch) · todo (create+check) ·
sklejone tool_calls DeepSeeka (deterministyczna reprodukcja historycznego buga E2.1) ·
**11 głębia delegacji** (domyślnie sub deleguje do wnuka, który nie może delegować dalej;
przy jawnym limicie 1 już sub nie może delegować) · **12 pętla poczty** (`kom_send`: rate-limit + licznik odbić `hop`,
a duch z `komunikator_visible:false` daje ten sam błąd co literówka i nie wycieka na listę) ·
**13 external RED** (narzędzie cudzego serwera MCP = obowiązkowa zgoda w `edge`, a do serwera
nie wychodzi żaden znacznik `_invocation*` — sprawdzane na atrapie klienta MCP przez `setup()`).

Scenariusze 11-13 są **offline-only** (`liveSkip`): wymagają wymuszenia zachowania, o którym
żywy model decyduje sam (wywołanie `delegate` z wnętrza suba, zaprojektowana sekwencja wysyłek,
atrapa zewnętrznego serwera).

Do tego **14 pisarze sesji (S36)** — event-log przeżywa autozapis i restart (`AgentMemory.saveSession` + świeża instancja `AgentMemory` na tym samym temp-vaultcie).

**Poligon F1 (numeracja 25+):**
- **25 parser myślenia** — myślenie modelu rozumującego nie wycieka do odpowiedzi, na DWÓCH
  torach naraz: LM Studio (inline `<think>…</think>`, znacznik ROZCIĘTY między chunki) i Ollama
  (natywne `message.thinking`, własny fake-serwer NDJSON odpalany z `asserts`). Sprawdza też, że
  tool call wysłany PO bloku myślenia dalej się parsuje i wykonuje. Offline-only.
- **26 pancerz ustawień** — regresja incydentu 2026-07-28: uszkodzony `settings.json` nie zostaje
  nadpisany przez load, ląduje na odkładce `settings.corrupt-<ts>.json`, śmieci NIE awansują na
  `settings.last-good.json` ani na dzienny backup, a plugin wstaje na defaultach i prowadzi turę.
- **27-35** — kolejne partie Poligonu (ostatnia dobra kopia ustawień, cykl i puls pamięci, przepis
  skilla, szablon suba, deep research, marker skilla, sprzątanie poczty, approval artefaktu).
  Opis każdego siedzi w nagłówku jego pliku — tu go świadomie nie duplikujemy.
- **36 web z pochodzeniem** — cała warstwa webowa na atrapach routera `requestUrl`: `web_search`
  przez Jinę, `web_read` na adresie Z WYNIKÓW (przechodzi) i na adresie WYMYŚLONYM przez model
  (odbija się o `urlRegistry` — wektor eksfiltracji przez URL). Plus parsowanie odpowiedzi
  pozostałych 4 dostawców (Tavily/Brave/Serper/SearXNG) wołanych wprost przez `executeWebSearch`,
  z inwariantem „obsłużył SAM, bez zejścia na podłogę Jiny".
- **37 semantyka i indeks** — prawdziwy `VaultIndexer` na wstrzykniętym, deterministycznym
  embedderze (worek słów + hasz): indeks publikuje się jako `plugin.oramaDb`, `search
  {mode:'semantic'}` realnie idzie przez wektory (`mode_used`), indeks NIE zawiera
  `.pkm-assistant/` ani No-Go, a `scope:'memory'` zostaje bez semantyki i mówi o tym notą —
  zachowanie KONTRAKTOWE (izolacja pamięci), nie luka.
- **38 multimodal offline** — `generate_image` na atrapie platformy: bajty w vaulcie są 1:1 z tymi
  z odpowiedzi, obok powstaje notatka z osadzeniem `![[…]]`. Plus STT (`transcribeAudio` wołane
  jak z czatu — to nie jest narzędzie MCP): ścieżka udana i trzy czytelne błędy. Vision świadomie
  poza zakresem (żyje w warstwie czatu).
- **39-46** — kolejne partie (pancerz ustawień c.d., delegacja/uczciwość suba w tle, ścieżka
  kanoniczna No-Go, Stop, nowy agent z pustą Ekipą, boot bez starterów skilli). Opis każdego w
  nagłówku jego pliku — świadomie nie dublowany tutaj (ogon dokumentacyjny sprzed tego commitu).
- **47 CLI odczyt** — cztery komendy CLI Obsidiana (`Plugin#registerCliHandler`, ≥1.12.2) wtyczki-
  nosiciela `companion/` (`pkm-assistant-dev:status`/`selftest`/`agent-prompt`/`memory-status`,
  patrz `companion/CLAUDE.md`): plugin (host) I `companion/` stoją w JEDNEJ atrapie `app`,
  komendy wołane DOKŁADNIE tak jak zrobiłby to Obsidian (`handler(params)` na worku
  `{klucz:'wartość'}`, parsowanie JSON ze „stdout"). Sprawdza kontrakt danych (rozwiązywanie
  imienia agenta, dokładnie/bez wielkości liter, `agent_not_found`, `memory-status agent=all`),
  zachowanie z HOSTEM NIEOBECNYM (`status` → `ready:false`, pozostałe trzy → `not_ready`) I że
  żadna komenda niczego nie zapisuje na dysku vaulta (migawka treści+mtime+sha256 całego drzewa
  przed konstrukcją `companion/` i po wszystkich wywołaniach, bez katalogu `.pkm-assistant/logs/`
  — uzasadnienie w nagłówku pliku scenariusza). Offline-only (CLI nie dotyka modelu).
- **49 limit25**: sub zużywa dokładnie 25 kroków bez odpowiedzi; blokujący delegate i bieg
  w tle zachowują `limit/partial`, dorobek i `success:false` tam, gdzie wynik jest blokujący.
- **50 synteza 500**: HTTP 500 w finalnym zapytaniu syntezy zachowuje odczyt w `partial_result`,
  outcome i handoff rejestru.
- **51 błąd narzędzia suba**: nieudany zapis pozostaje efektem `error`, widocznym w krokach
  rejestru i trace, mimo że sub kończy odpowiedzią.
- **52 Stop suba czekającego na slot modelu**: przy limicie dwóch delegacji oba biegi mają
  wpisy w rejestrze, ale tylko jeden slot modelu. Stop na drugim wpisie daje `stopped/by user`,
  zero requestów tego suba, `finished` pierwszego, `success:false` i liczniki
  `finished:1, partial:0, failed:1`. Stop zadania czekającego w kolejce puli delegacji,
  testuje osobno scenariusz 55.
- **53 późny wynik**: odpowiedź modelu z `tool_call`, zwolniona po `requestStop`, nie uruchamia
  narzędzia i nie zmienia terminalnego outcome.
- **54 zapis raz i izolacja**: sub zapisuje plik dokładnie raz, a outcome i handoff zachowują
  `check: matches`; blok `subagent_call` trafia do sesji zlecającego, bez pliku sesji obcego agenta.
- **55 Stop w kolejce puli**: dwa zadania przy szerokości puli 1, Stop drugiego przed startem,
  brak auto-tury po Stopie i oczekiwanie wyniku w kolejce oraz odmowa inicjalizacji oczekującego zadania.
- **56 pytanie i odpowiedź**: pytanie z tła budzi prowadzącego, odpowiedź trafia do tego samego wątku, a wynik wraca raz.
- **57 brak odpowiedzi**: sterowany zegar pytania odmierza 300000 ms; wynik częściowy zachowuje pytanie i dorobek bez syntezy.
- **58 Stop podczas pytania**: wynik zachowuje pytanie i dorobek, a po Stopie nie ma kolejnej auto-tury.
- **59 dwa pytania**: dwa oczekujące suby dostają właściwe odpowiedzi, a tury prowadzącego nie nakładają się.
- **60 delegacja blokująca**: kontynuacja oddaje pokwitowanie z pytaniem i przechodzi do tła, skąd wraca wynik.
- **61 błąd po dopisaniu**: wyjątek renderowania po append nie ponawia dostarczenia pytania.
- **62 zwykła delegacja w tle**: wynik bez pytania dociera do automatycznej tury.
- **63 zwykła delegacja blokująca**: kontynuacja bez pytania oddaje wynik w zwrotce.
- **64 ask_user bez subów**: odpowiedź użytkownika dociera do prowadzącego.
- **65 Stop zwykłego suba**: zatrzymanie biegu bez pytania nie budzi prowadzącego.
- **66 plan zależności (2.4.6)**: A/B pracują równolegle, C czeka na oba; dostaje pełne krótkie
  wyniki albo jawnie przycięte do wspólnego limitu 4096 znaków. Sprawdza oba porządki kończenia,
  stany rejestru i doręczenie każdego wyniku raz z raportem planu, bez dodatkowego zbiorczego powiadomienia.
- **67 plan awaria (2.4.6)**: błąd HTTP modelu A blokuje C z przyczyną A i bez uruchomienia modelu;
  niezależne B kończy normalnie. Raport blokady wraca do prowadzącego, który decyduje o ponowieniu.
  Oba scenariusze są offline-only i używają publicznego MCP, rejestru oraz notifiera; odbiornik zastępuje UI czatu.

**Kopie robocze subów 2.4.7 (P6, offline):**

- **68 zapis do kopii** — sub czyta „Szkic”, vault zachowuje „Baza”.
- **69 dwa suby, jedna ścieżka** — niezależne A/B; przyjęcie A powoduje konflikt B.
- **70 edycja bazy** — „Kuba” blokuje przyjęcie; pierwsza baza przetrwa kolejne zapisy.
- **71 przyjęcie i odrzucenie** — osobne decyzje X/Y, pokwitowanie i trwały ponowny odczyt.
- **72 restart** — nowa instancja pluginu nad tym samym temp-vaultem odnajduje kopie bez startu subów; przyjęcie nadal działa.
- **73 plan i Stop** — C czyta zamknięte A/B i zapisuje własną kopię; Stop zachowuje dorobek, blokuje następnika i późne write.

Scenariusz **54** nadal sprawdza pojedynczy zapis, właściciela sesji i dorobek, teraz w kopii.
Skrypty 66–75 rozpoznają zadanie po zdjęciu najwyżej jednego początkowego bloku `<context>`/`<kontekst>` (`scenarios/_contextBlock.ts`); 74 sprawdza blok w żądaniu czatu i osobne pole `context_block` w zapisanej sesji, a skrypt kopii sprawdza go w zadaniu suba. `scenarios/_subAgent.ts` rozpoznaje żądanie sub-agenta po angielskiej ramie.
Atrapa desktopowego hosta udostępnia `window.require`, aby produkcyjny magazyn mógł
atomowo publikować pliki w temp-vaulcie. Nowe scenariusze czekają na zdarzenia/barierę,
sprawdzają zwrotki prawdziwego MCP i odtwarzają magazyn z dysku przez publiczne barrele.

Scenariusze 56 i 59 używają produkcyjnego dostawcy powiadomień, `send_message`,
`append_message`, rezerwacji, pętli, egzekucji narzędzi i finalizacji. Gospodarz Node nie jest
pełnym `ChatView`: ma atrapę DOM i pamięci sesji, a callbacki prezentacji narzędzi
i obsługi przebiegu narzędzi są uproszczone. Sprawdzają przekazanie zdarzenia do zapisu, nie
trwałość pliku sesji ani rzeczywisty wygląd w Obsidianie.

Asercje dostają też `plugin` — ŻYWY obiekt pluginu tego biegu (przed cleanupem). Scenariusz może
po turze wołać produkcyjne API na tym samym temp-vaultcie (`14_sesja_pisarze` symuluje tak autozapis
`AgentMemory.saveSession` i restart Obsidiana przez świeżą instancję `AgentMemory`).

⚠️ **Czego harness NIE robi sam: nie pisze pliku `sessions/active/`.** Bieg to `runExploratoryTurn`
→ `runAgentLoop`, czyli pętla BEZ czatu, a pisarzem zdarzeń w produkcji jest
`modules/chat/chat/chat_streaming.js`. Scenariusz, który potrzebuje pliku sesji, odgrywa rolę czatu
sam — produkcyjnym `AgentMemory.appendToActiveSession` (wzorzec: `14_sesja_pisarze`).

## Trace — okno w proces myślenia

Każdy bieg pisze `.pkm-assistant/logs/trace.log` w temp-vaultcie (przy `--keep-vault` zostaje):
`loop.start → model.done → tool.pre/tool.blocked/tool.post → backstop? → loop.end`.
To jest Szklane Pudło piętro 1 (E2.2) karmiące piętro 2: asercje scenariuszy parsują trace
(`scenarios/_asserts.js: parseTrace`).

Gotcha: `MCPClient.executeToolCall` nigdy nie rzuca — błędy wracają jako `{isError:true}`
w wyniku, więc `tool.post` ma status `ok` także przy odmowie. Asercje blokad kluczują na
stanie fs + treści wyniku, nie na statusie tool.post.

## Znane granice atrapy (świadomie płytkie)

- `metadataCache` v1-lite: `getFileCache→{frontmatter}`, `resolvedLinks={}` — wystarcza,
  bo RetrievalEngine/VaultIndexer mają fallbacki; rozbudować, gdy scenariusz tego zażąda.
- UI (Modal/ItemView/Setting) konstruuje się, nie renderuje — harness nie testuje UI.
- Boot ~0,15 s (było ~3,2 s do 2026-08-23): oba okna czekania na starcie wycięte z produkcji —
  konfigurowalny sen startowy zniknął razem ze starym środowiskiem, a ślepy sen 3000 ms przed
  ładowaniem danych zastąpiło zdarzenie `workspace.onLayoutReady` (`waitForLayoutReady`
  w `core/layoutReady.ts`). Atrapa woła ten callback przez `queueMicrotask`, więc dry-boot
  mierzy dziś głównie realną robotę.
- Agenci: fixture `Tester` (pełen dostęp) + `Ciasny` (tylko przypisane foldery, disabled
  write/delete/create_folder) + `Jaskier` (wszyty w plugin — zawsze dochodzi). Scenariusz
  potrzebujący agenta na innej platformie dokłada własny YAML przez `fixtures` z polem
  `model: <platforma>/<model>` (wzór: `25_think_parser`).
- Embeddingi: brak providera w fixture → semantyka degraduje do `no_provider` (uczciwa nota,
  jak w produkcji bez konfiguracji). Scenariusz, który POTRZEBUJE żywej semantyki, podstawia
  własny model pod `env.embeddings.default` i stawia swój `VaultIndexer`
  (wzór: `37_semantyka_indeks`). Bieg z prawdziwym providerem = osobna decyzja (ew. Ollama).


Runda poprawek 1 dla 2.4.7 dodaje scenariusze 74 (przywrócona sesja bez epoki →
produkcyjne send_message → zapis workera do kopii → ponowny odczyt epoki) i 75
(delegate → sub_agent task → odczyt poprzedniej kopii i nowy szkic). Łącznie 65
scenariuszy offline. `_runner` i 51 przekazują origin rzeczywistej trwałej sesji.
43 sprawdza brak zgody na propozycję, zgodę przy przyjęciu i autonomię operacji poza
kopią po przełączeniu agenta. Scenariusze 68–73 i kontrola jednokrotnego zapisu w 54
pozostają częścią bramki. Wszystko działa w Node, bez Obsidiana/CDP.

Stanowa atrapa workspace śledzi otwarte pliki i karty, a scenariusz 76 sprawdza nawigację `obsidian_app` oraz odmowę No-Go.
Scenariusz 77 sprawdza produkcyjną blokadę zrzutu oraz przygotowany przepływ zrzutu po jawnym włączeniu w teście.

Atrapa `electron` domyślnie odrzuca zrzut bez ustawionej ramki; scenariusz 77 sprawdza zrzut treści aktywnej karty, przekazanie obrazu przez czat i ochronę No-Go.
