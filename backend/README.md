# Code Garden — backend autoryzacji

## Rozszerzone testy

Przed uruchomieniem nowej wersji API wykonaj `alembic upgrade head` — migracja
`0023` dodaje typy `OUTPUT_REGEX`, `OUTPUT_NUMBER` i `OBJECT` do ograniczenia tabeli
`task_tests`. Starsze definicje zachowują dotychczasowe zasady porównań, a nowe
opcje są domyślnie wyłączone. Cofnięcie migracji wymaga wcześniejszego usunięcia
lub zmiany definicji korzystających z nowych typów.

### Struktura kodu

Wszystkie reguły przyjmują opcjonalne `occurrence`: `REQUIRED` (domyślnie) lub
`FORBIDDEN`. Błąd składni nie zalicza żadnej reguły, także zakazu. Analiza AST
nie wykonuje kodu i obejmuje również niewykonywane gałęzie.

| Reguła | Konfiguracja i znaczenie |
| --- | --- |
| `IMPORTS_MODULE` | `expected_value`: moduł źródłowy importu, także `from … import` i aliasy; import podmodułu potwierdza moduł nadrzędny; importy względne pomijamy |
| `METHOD_EXISTS` | `class_name` i `expected_value`: metoda bezpośrednio zdefiniowana w ciele wskazanej klasy, także `async def`; bez metod odziedziczonych |
| `USES_INHERITANCE` | `class_name` i `expected_value`: bezpośrednia klasa bazowa zapisana w AST, także `module.Base`; aliasy nie są rozwiązywane |
| `USES_ELSE` | `else` instrukcji warunkowej; nie obejmuje `else` pętli ani `try` |
| `USES_ELIF` | Warunek `elif`; `else` z zagnieżdżonym `if` nie jest `elif` |
| `USES_TRY_EXCEPT` | `try` z co najmniej jednym `except` lub `except*`; samo `finally` nie wystarcza |
| `USES_LIST_COMPREHENSION` | Wyrażenie listowe; bez generatorów i wyrażeń zbiorowych/słownikowych |
| `USES_LAMBDA` | Funkcja anonimowa |
| `USES_MATCH` | Instrukcja `match/case` |

`CALLS_FUNCTION` z prostą nazwą (np. `sort`) sprawdza również nazwę metody
(`lista.sort()` i `stworz_liste().sort()`). Nazwa z kropką (np. `math.sqrt`)
wymaga dokładnie takiej postaci wywołania w AST. Zakaz `sort` nie obejmuje
`sorted` — można dodać osobną regułę. Nie jest to analiza aliasów ani przepływu danych.

### Output

- `INPUT_OUTPUT` dopuszcza teraz `expected_output: ""` i wtedy wymaga pustego
  stdout: samo `print()` nie zalicza testu. Dla niepustych oczekiwań nadal
  ignoruje końcowe nowe linie. Jawnie włączona normalizacja białych znaków
  pozwala traktować biały tekst jako pusty.
- `ignore_case: true` stosuje Unicode `casefold()` dla porównania dokładnego
  i fragmentu. Domyślnie wielkość liter ma znaczenie.
- `ignore_whitespace: true` zamienia sekwencje białych znaków na pojedyncze spacje
  i usuwa je z początku/końca. `a b` nie jest równoważne `ab`.
- `OUTPUT_REGEX` przyjmuje w `expected_output` wzorzec Pythona, maksymalnie 2048
  znaków. Używa `fullmatch`, także dla końcowej nowej linii. `ignore_case` włącza
  `re.IGNORECASE`, a `ignore_whitespace` normalizuje wyłącznie stdout. Przykład
  wzorca daty: `\d{4}-\d{2}-\d{2}\n?`. Porównanie działa w osobnym procesie
  z limitem 1 s; przekroczenie limitu daje błąd konfiguracji/usługi 503, bez
  fałszywego wyniku ucznia. Proces otrzymuje wyłącznie teksty jako JSON,
  nigdy wykonywalny kod ucznia.
- `OUTPUT_NUMBER` wymaga całego stdout jako jednej skończonej liczby (pomija
  otaczające białe znaki), np. `3.14159\n`. `NaN`, nieskończoność i dodatkowe
  komunikaty nie przechodzą. `expected_output` również zawiera tekst liczby.

Tolerancje `absolute_tolerance` i `relative_tolerance` są nieujemnymi,
skończonymi liczbami; domyślnie obie wynoszą 0. Porównanie spełnia warunek
`abs(actual - expected) <= max(absolute_tolerance, relative_tolerance * max(abs(actual), abs(expected)))`.
Dotyczy to outputu liczbowego, wartości funkcji, stanu argumentów i kroków obiektów.
W kolekcjach JSON tolerancja działa rekurencyjnie, zachowując strukturę i kolejność
list. Wartości logiczne pozostają odrębne od liczb.

### Funkcje i obiekty

`FUNCTION` nadal wymaga `function_name` i `arguments`. Opcjonalne
`keyword_arguments` jest obiektem JSON przekazywanym jako `**kwargs`.
Można oczekiwać `expected_result` (również `null`), `expected_exception`
(nazwa klasy wyjątku, także jej podklasy) lub stanu argumentów po wywołaniu:
`expected_arguments` i `expected_keyword_arguments`. Stan argumentów można
sprawdzać razem z wynikiem lub samodzielnie. Oczekiwany wyjątek jest osobnym,
wykluczającym się trybem. Wyjątek przy importowaniu rozwiązania nie zalicza
testu oczekiwanego wyjątku z funkcji.

Przykład sortowania w miejscu:

```json
{"function_name":"sortuj","arguments":[[3,1,2]],"expected_arguments":[[1,2,3]]}
```

`OBJECT` tworzy nową instancję `class_name` z `arguments` i `keyword_arguments`.
Następnie wykonuje od 1 do 50 kroków `steps`, kolejno na tej samej instancji:

- `CALL`: `name`, opcjonalne `arguments` i `keyword_arguments`; może sprawdzać
  `expected_result` albo `expected_exception`. Bez oczekiwania wymaga poprawnego
  wykonania, również gdy metoda zwraca obiekt nieserializowalny do JSON.
- `ATTRIBUTE`: `name` i wymagane `expected_result`, odczyt atrybutu po poprzednich krokach.

Każdy krok może mieć własną tolerancję. Wyniki są utrwalane po każdym kroku,
zanim następny krok zmieni obiekt. Cały test musi się zmieścić w limitach zadania.
Nieoczekiwany wyjątek, błąd konstruktora lub niezgodny krok oznacza niezaliczenie.
Oczekiwania pozostają na backendzie; do Judge0 trafiają wyłącznie kod ucznia
i dane potrzebne do wywołań. Publiczne wyniki są widoczne uczniowi, prywatne
pozostają dostępne nauczycielowi w istniejącej historii rozwiązań.

```json
{"class_name":"Player","keyword_arguments":{"hp":5},"steps":[
  {"kind":"CALL","name":"heal","arguments":[3]},
  {"kind":"ATTRIBUTE","name":"hp","expected_result":8}
]}
```

## Testy strukturalne zmiennych

Reguły `VARIABLE_EXISTS` („Zmienna istnieje”) i `VARIABLE_USED` („Zmienna została
użyta”) przyjmują w `expected_value` nazwę zmiennej Pythona. Wielkość liter ma
znaczenie. Analizator AST działa w interpreterze zadania w Judge0, bez wykonywania
kodu ucznia. Nowe reguły korzystają z istniejącego typu `STRUCTURAL` i konfiguracji
JSONB, więc nie wymagają dodatkowej migracji.

Istnienie oznacza związanie nazwy: cel przypisania (także adnotowanego), parametr,
zmienna pętli lub comprehension, `with ... as`, import, `except ... as` lub
przechwycenie we wzorcu `match`. Użycie oznacza odczyt nazwy (`ast.Name` z `Load`),
także w wyrażeniu f-stringa. `x += 1` jest zarówno przypisaniem, jak i odczytem.
Samo `x = 1`, ponowne przypisanie i `del x` nie są odczytem. Komentarze, zwykłe
napisy i nazwy atrybutów (`obiekt.x`) nie potwierdzają zmiennej `x`.

Reguły są niezależne i obejmują wszystkie zakresy w kodzie, w tym ciała funkcji
i niewykonywane gałęzie. To analiza składniowa, bez sprawdzania kolejności,
przepływu sterowania i zgodności zakresów. Samo `print(x)` potwierdza odczyt `x`,
ale nie jej istnienie. Definicje funkcji i klas mają osobne dotychczasowe reguły.
Błąd składni oznacza niezaliczenie testów strukturalnych.

## Test outputu „zawiera”

Typ `OUTPUT_CONTAINS` (w formularzu: „Output zawiera”) korzysta z konfiguracji
`input_data` i niepustego `expected_output`. Test przechodzi,
gdy program zakończy się poprawnie, a stdout zawiera oczekiwany fragment tekstu.
Sprawdzany jest dosłowny fragment, bez wyrażeń regularnych. Wielkość liter,
spacje, tabulatory i nowe linie mają znaczenie, również na końcu fragmentu.
Jedynie końce linii CRLF są zamieniane na LF po obu stronach porównania.
Sam biały znak jest poprawnym fragmentem; pusty tekst jest odrzucany.
Przykładowo `Julia` pasuje do `Cześć Julia!`, ale nie do `Cześć julia!`.
Opis dotyczy ustawień domyślnych; opcje ignorowania wielkości liter i białych
znaków są dostępne w formularzu. `INPUT_OUTPUT` dopuszcza także pusty output.

Przed uruchomieniem nowej wersji API wykonaj `alembic upgrade head`
(migracja `0022` rozszerza ograniczenie typów w `task_tests`). Cofnięcie migracji
wymaga wcześniejszego usunięcia lub zmiany definicji `OUTPUT_CONTAINS`.

## Limity wykonywania kodu

`POST /student/tasks/{id}/run`, `/check` i `/submissions` korzystają ze wspólnego
mechanizmu dopuszczania żądań w PostgreSQL. Zgłoszenie audytowe potwierdzono:
wcześniejszy `AuthRateLimiter` nie obejmował tych tras. Limiter logowania pozostaje
osobnym mechanizmem; jego stan również jest współdzielony w PostgreSQL.

Domyślne limity (konfigurowalne w `.env`):

| Ustawienie | Domyślnie | Zakres |
| --- | --- | --- |
| `EXECUTION_WINDOW_SECONDS` | 60 | przesuwne okno czasu |
| `EXECUTION_REQUESTS_PER_WINDOW` | 12 | suma run/check/submissions na ucznia |
| `EXECUTION_SUBMISSIONS_PER_WINDOW` | 3 | dodatkowy limit formalnych wysyłek w tym samym oknie |
| `EXECUTION_USER_CONCURRENCY` | 1 | równoległe żądania jednego ucznia, łącznie dla trzech tras |
| `EXECUTION_GLOBAL_CONCURRENCY` | 2 | równoległe żądania we wszystkich procesach/instancjach API |
| `EXECUTION_LEASE_SECONDS` | 360 | wygaśnięcie osieroconej rezerwacji; minimum 330 s |

Wdrożenie wymaga `alembic upgrade head` (migracja `0020`) przed uruchomieniem API.
Wszystkie procesy i instancje kierujące do tego samego Judge0 muszą używać tej
samej bazy i tych samych limitów. Globalny limit dopasuj do rzeczywistej liczby
workerów sandboxa; domyślny Judge0 ma `COUNT=2`. Nie potrzeba dodatkowego Redis.

Krótka transakcja READ COMMITTED używa `pg_try_advisory_xact_lock`, wylicza
aktualne limity na podstawie zegara bazy i zapisuje rezerwację. Dzięki temu dwa
procesy nie dopuszczają jednocześnie żądań na podstawie tego samego wolnego
miejsca. Transakcja limitera kończy się przed Judge0. Brak miejsca albo zajęta
blokada powoduje natychmiastowe `429` z `Retry-After` (sekundy), bez kolejki
oczekujących wykonań w pamięci API. Nagłówek jest udostępniony frontendowi przez
CORS. Frontend pokazuje czas ponowienia i nie ponawia wykonania automatycznie.
Mechanizm blokad opisuje [dokumentacja PostgreSQL](https://www.postgresql.org/docs/16/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS).

Jedna rezerwacja obejmuje całe żądanie check/submissions. Checker wykonuje
testy sekwencyjnie, więc w normalnym przebiegu każde dopuszczone żądanie ma
najwyżej jeden aktywny job. Obejmuje to także analizę strukturalną.
Odrzucone przez limiter żądania nie trafiają do Judge0, nie tworzą submission
i nie zwiększają licznika sprawdzeń. Każde dopuszczone żądanie zużywa budżet
czasowy, również gdy później kończy się walidacją lub konfliktem rewizji.

Po wyniku końcowym Judge0, błędzie walidacji lub błędzie przed wysłaniem joba
miejsce jest zwalniane. Timeout POST/pollingu i anulowanie requestu mogą pozostawić
job po stronie Judge0: wtedy miejsce zostaje zajęte do wygaśnięcia lease.
Sam restart procesu nie resetuje limitów. Lease jest dłuższy od 300 s deadline
checkera; nie ma długiego locka ani heartbeat wymagającego zdrowego procesu API.
Brak bazy/tabeli limitera daje `503` z `Retry-After: 5`, bez wykonania kodu.
Błąd zwalniania slotu nie zmienia poprawnie zapisanej wysyłki w błąd HTTP;
rezerwacja wygaśnie i pojawi się ostrzeżenie w logu.

Tabela `execution_requests` zawiera wyłącznie identyfikator rezerwacji,
użytkownika, operację i czasy. Wygasłe wpisy starsze niż okno są usuwane przy
następnych dopuszczeniach. To nie jest historia kodu ani wyników.
Stan aktywnych rezerwacji można sprawdzić przez:

```sql
SELECT operation, count(*) FROM execution_requests
WHERE active_until > clock_timestamp() GROUP BY operation;
```

Pozostaje ograniczenie transportu: API nie może udowodnić, że osierocony job
opuścił zewnętrzną kolejkę po wygaśnięciu lease. Przy awarii Judge0 monitoruj
jego kolejkę i zatrzymaj dopuszczanie ruchu na czas jej opróżniania/odtwarzania.
Nie wystawiaj Judge0 bezpośrednio klientom; obejście API ominęłoby limity.
Testy obejmują przeciążenie na osobnych połączeniach, osobne procesy Pythona,
równoległe wywołania trzech tras, odzyskanie wygasłego slotu, limity czasowe,
brak fallbacku do pamięci oraz odróżnianie błędów przed POST od niepewnego joba.
Transakcje odczytowe requestu są zamykane przed użyciem osobnego połączenia
limitera; test z pulą jednego połączenia chroni przed zakleszczeniem tej ścieżki.

## Zarządzanie użytkownikami (KAN-23)

Router `/admin/users` udostępnia listę z filtrami i paginacją, szczegóły, PATCH
loginu/emaila oraz akcje aktywacji, dezaktywacji i akceptacji/odrzucenia nauczyciela.
Wymaga aktywnego ADMIN. `require_role` sprawdza również `status` konta i akceptację
nauczyciela. `/auth/me` pozostaje dostępne jako metadane sesji konta ograniczonego.

Migracja `0002` ustawia istniejące konta jako ACTIVE, a istniejących nauczycieli
jako PENDING — wymagają decyzji administratora. Samo activate nie zatwierdza
nauczyciela, a approve-teacher nie aktywuje nieaktywnego konta.

Pełny kontrakt, model statusów i scenariusze: [KAN-23](../docs/KAN-23.md).
Testy PostgreSQL (auth i admin) wymagają jednorazowej bazy `*_test` wskazanej przez
`TEST_DATABASE_URL`; fixture czyszczą tabelę users wyłącznie w tej bazie.

## Kontrola ról (KAN-22)

`app/api/dependencies.py` udostępnia `require_role(*roles: UserRole)`.
Guard korzysta z `get_current_user`: weryfikuje JWT z HttpOnly cookie i pobiera
aktualnego użytkownika z bazy. Brak poprawnej sesji daje 401, niedozwolona rola 403.
Nie ma hierarchii ról ani automatycznego dostępu administratora do innych obszarów.

Przykład ochrony przyszłego endpointu (nie jest dodany do API):

```python
from fastapi import Depends
from app.api.dependencies import require_role
from app.models.user import User, UserRole

@router.get("/example")
def example(user: User = Depends(require_role(UserRole.TEACHER))):
    ...
```

Jeśli endpoint nie potrzebuje obiektu użytkownika, użyj
`dependencies=[Depends(require_role(UserRole.ADMIN))]` na endpointzie lub routerze.
Kilka ról można dopuścić jawnie przez `require_role(UserRole.STUDENT, UserRole.TEACHER)`.
Dla operacji zmieniających dane zachowaj również istniejącą kontrolę `check_origin`.
KAN-22 nie dodaje endpointów biznesowych. Testy `tests/test_roles.py` tworzą wyłącznie
testową aplikację i sprawdzają macierz ról, brak/niepoprawną sesję oraz zmianę roli.

GitHub Actions uruchamia check `Backend tests` dla pull requestów i pushów do
`main`: instaluje zależności z lockfile, uruchamia PostgreSQL 17, stosuje migracje,
wykonuje testy (w tym integracyjne) i `alembic check`. Baza jest jednorazowa.
Aby check blokował merge, dodaj `Backend tests` do wymaganych statusów w regułach
ochrony gałęzi GitHub; sam plik workflow nie ustawia ochrony gałęzi.

Endpointy `/auth/login` i `/auth/register` mają wspólny limit 30 requestów na minutę
na IP. Logowanie ma dodatkowo limit 10 prób na minutę na znormalizowany login.
Przekroczenie zwraca HTTP 429 i nagłówek `Retry-After`, przed operacją Argon2.
Liczniki są współdzielone przez PostgreSQL i nie resetują się po restarcie API.
Przed uruchomieniem zaktualizowanego backendu wykonaj `alembic upgrade head`
(migracja `0021`). Lokalnie działa to z dotychczasową bazą; nie potrzeba Redis
ani nowej usługi w Compose. Wszystkie workery/instancje muszą używać tej samej bazy.
Adres klienta pochodzi z połączenia ASGI; za proxy skonfiguruj zaufane adresy
proxy w Uvicorn, aby limit obejmował rzeczywiste IP klientów.

Stan limitera ma stałą pulę 10 000 wierszy `auth_rate_limit_buckets`; ograniczenie
slotów i maksymalnie 100 znaczników czasu na klucz jest wymuszone także w bazie.
Współdzielą ją logowanie/rejestracja, wyszukiwanie uczniów (100/min/nauczyciela)
i dołączanie kodem (30/min/ucznia). Klucze zawierają zakres i hash wartości,
bez zapisu jawnego IP/loginu. Progi i przesuwne okno 60 sekund nie zmieniły się.

Każda krótka transakcja używa zegara bazy, blokady doradczej dla danego klucza
i blokady jego wiersza. Odczyt wskazuje klucz przez unikalny indeks; przeglądane
są tylko jego znaczniki czasu. Nowy klucz pobiera jedno wygasłe miejsce przez
indeks `(expires_at, slot_id)` i `LIMIT 1 FOR UPDATE SKIP LOCKED`. Nie ma pełnego
skanowania ani zliczania kluczy przy żądaniu. Wygasanie jest automatyczne i leniwe:
po 60 sekundach wpis przestaje ograniczać, a jego miejsce może zostać ponownie
użyte. Nie ma procesu sprzątającego; nieużywane, wygasłe hashe mogą pozostać
w stałej puli do ponownego użycia miejsca.

Zapełnienie puli zwraca `429` z `Retry-After` bez wyrzucania aktywnych wpisów,
więc losowanie loginów nie resetuje istniejących limitów. Budżet jest zapisywany
w osobnej transakcji przed weryfikacją hasła i pozostaje zużyty również po `401`.
Trasy grup zwalniają odczytową transakcję autoryzacji przed wywołaniem limitera,
więc działają także z pulą jednego połączenia. Timeout blokady (1 s), timeout
zapytania (2 s) lub awaria storage dają `503` z `Retry-After: 5`; nie ma fallbacku
do pamięci procesu ani pominięcia ochrony. Tabela podlega zwykłemu autovacuum PostgreSQL.

FastAPI + PostgreSQL. Frontend pozostaje bez zmian. Python 3.9+ (implementację sprawdzono na 3.9.6).

## Instalacja i uruchomienie

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
python -c 'import secrets; print(secrets.token_urlsafe(48))'
```

W `.env` ustaw wygenerowany `JWT_SECRET` i własne hasło PostgreSQL w obu miejscach:
`POSTGRES_PASSWORD` oraz `DATABASE_URL`. Znaki specjalne w haśle URL muszą być zakodowane.
Przykładowy sekret jest celowo odrzucany przy starcie. `.env` jest ignorowany przez Git.
Jeżeli lokalna `.env` została już utworzona, zachowaj ją zamiast nadpisywać.

```bash
docker compose up -d --wait
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Alternatywnie ustaw `DATABASE_URL` dla własnego PostgreSQL i pomiń Docker.
Proces musi startować z katalogu `backend/`. Dokumentacja API: http://localhost:8000/docs.

```bash
curl -i http://localhost:8000/health
# HTTP 200, {"status":"ok"}
```

`/health` sprawdza żywotność aplikacji, nie połączenie z bazą. Tabelę tworzy Alembic,
nie automatyczne `create_all`. Pierwsza rewizja `0001` tworzy `users`, enum
`user_role`, ograniczenia unikalności i wymaganie emaila nauczyciela.

## Struktura

```text
backend/
├── app/
│   ├── main.py                  # FastAPI, CORS, health
│   ├── api/auth.py              # register, login, logout, me
│   ├── api/dependencies.py      # bieżący użytkownik, kontrola Origin
│   ├── models/user.py           # ORM User, enum STUDENT/TEACHER/ADMIN
│   ├── schemas/auth.py          # walidacja wejścia i publiczna odpowiedź
│   ├── services/auth.py         # rejestracja i uwierzytelnianie
│   ├── core/config.py           # konfiguracja środowiskowa
│   ├── core/security.py         # Argon2id, JWT HS256
│   ├── db/base.py               # baza modeli SQLAlchemy
│   └── db/session.py            # silnik i sesje per request
├── alembic/env.py
├── alembic/script.py.mako
├── alembic/versions/0001_create_users.py
├── alembic.ini
├── compose.yaml                 # lokalny PostgreSQL 17
├── .env.example
├── requirements.txt
├── requirements-dev.txt
├── requirements.lock.txt        # wersje środowiska, na którym wykonano testy
├── pytest.ini
└── tests/                       # bezpieczeństwo i integracja PostgreSQL
```

## Zależności

- FastAPI — API i walidacja Pydantic.
- Uvicorn — serwer ASGI.
- SQLAlchemy 2 — ORM.
- Alembic — migracje.
- psycopg[binary] — sterownik PostgreSQL.
- pydantic-settings — konfiguracja `.env` i zmiennych środowiskowych.
- email-validator — walidacja emaila.
- pwdlib[argon2] — hashowanie Argon2id.
- PyJWT — podpisywanie i weryfikacja JWT.
- Testy: pytest i HTTPX.

Zakresy kompatybilnych wersji są w `requirements*.txt`. Dokładne wersje wszystkich
zainstalowanych zależności, także pośrednich i testowych, są w `requirements.lock.txt`.
Można odtworzyć środowisko przez `pip install -r requirements.lock.txt`.

## Reguły i sesja

Login: 3–50 znaków, litery ASCII, cyfry, `_`, `.`, `-`. Login i email są przycinane
i zamieniane na małe litery; unikalność w bazie obejmuje więc również wielkość liter
przy rejestracji przez API. Hasło: 8–128 znaków, bez przycinania. Uczeń może pominąć
email lub przekazać `null`; pusty string nie jest poprawnym emailem. Nauczyciel musi
podać email. Rejestracja domyślnie wybiera `STUDENT`, a `ADMIN` zwraca 422.
Nie ma publicznego endpointu tworzącego administratorów.

Rejestracja zwraca 201 i nie loguje automatycznie. Logowanie przyjmuje JSON z loginem
i hasłem, zwraca dane użytkownika i ustawia `access_token`. Cookie ma `HttpOnly`,
`SameSite=lax`, `Path=/` oraz czas życia odpowiadający JWT (domyślnie 30 minut).
`COOKIE_SECURE=false` lokalnie; na produkcji ustaw `true` i używaj HTTPS.
JWT zawiera identyfikator użytkownika, czas wydania/wygaśnięcia, issuer i audience.
Rola jest odczytywana z bazy, nie z danych przesłanych przez klienta.

`/me` akceptuje tylko cookie. JWT ani hash hasła nie są obecne w JSON.
Logout usuwa cookie i zwraca 204; jako mechanizm JWT bez stanu nie unieważnia kopii
wcześniej wydanego tokenu przed jego wygaśnięciem. Refresh tokenów nie ma.
Brak sesji lub niepoprawny/wygasły JWT: 401; konflikt loginu/emaila: 409;
niepoprawne dane: 422; niedozwolony Origin: 403.

## Przykładowe requesty

```bash
# Uczeń bez emaila
curl -i http://localhost:8000/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"login":"student1","password":"ExamplePassword123!","role":"STUDENT"}'

# Nauczyciel z wymaganym emailem
curl -i http://localhost:8000/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"login":"teacher1","email":"teacher1@example.com","password":"ExamplePassword123!","role":"TEACHER"}'

# Logowanie; curl zachowuje HttpOnly cookie w pliku
curl -i -c /tmp/code-garden-cookies.txt http://localhost:8000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"login":"student1","password":"ExamplePassword123!"}'

curl -i -b /tmp/code-garden-cookies.txt http://localhost:8000/auth/me

curl -i -b /tmp/code-garden-cookies.txt -c /tmp/code-garden-cookies.txt \
  -X POST http://localhost:8000/auth/logout

# Po wylogowaniu: 401
curl -i -b /tmp/code-garden-cookies.txt http://localhost:8000/auth/me
```

W przyszłej integracji React używaj `credentials: "include"` w `fetch` (również
przy logowaniu i wylogowaniu). Nie odczytuj ani nie zapisuj tokenu w JavaScript.
`CORS_ORIGINS` jest listą JSON jawnych originów, domyślnie localhost/127.0.0.1:5173;
CORS dopuszcza credentials. Używaj konsekwentnie `localhost` albo `127.0.0.1`
po obu stronach. Przy `SameSite=lax` frontend i backend na produkcji muszą działać
w obrębie tej samej witryny. Wpisz produkcyjny origin w `CORS_ORIGINS`.
POST sprawdza Origin przeglądarki; requesty CLI bez Origin są dopuszczone.

## Testy

```bash
pytest -q
```

Bez `TEST_DATABASE_URL` pomijane są testy integracyjne. Wymagają osobnej,
jednorazowej bazy z nazwą kończącą się `_test`; testy czyszczą jej tabelę `users`.

```bash
docker compose exec -T db createdb -U code_garden code_garden_test
# Wstaw lokalne hasło zgodne z .env, nie prawdziwy sekret produkcyjny:
TEST_DATABASE_URL='postgresql+psycopg://code_garden:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/code_garden_test' pytest -q
alembic check
```

Testy sprawdzają rejestrację obu ról, odrzucenie ADMIN, unikalność, login,
HttpOnly/SameSite/Secure, me/logout, błędne i wygasłe JWT, hashowanie oraz CORS/Origin.
