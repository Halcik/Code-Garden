# Frontend — integracja autoryzacji

## Zarządzanie użytkownikami (KAN-23)

`/admin` zawiera listę, filtry roli/statusu/akceptacji, paginację, szczegóły i akcje
zarządzania kontami. Widok obsługuje jasny i ciemny motyw na podstawie ekranu Figmy.
Konta nieaktywne oraz nauczyciele oczekujący/odrzuceni widzą komunikat o statusie
z możliwością ponowienia i wylogowania zamiast pełnego panelu.

Requesty są w `src/api/admin.ts`, wspólny transport cookie w `src/api/client.ts`.
Testy zachowania routingu i administracji uruchamia `npm test` (Vitest + jsdom).
Build: `npm run build`. Oba checki są uruchamiane w GitHub Actions.
Szczegóły i scenariusze ręczne: [KAN-23](../docs/KAN-23.md).

Sesja zalogowanego użytkownika jest dodatkowo sprawdzana po powrocie do karty
lub okna oraz co minutę, gdy karta jest widoczna. HTTP 401 czyści użytkownika
i przywraca formularz logowania. Błąd połączenia zachowuje stan użytkownika
i pokazuje komunikat. HTTP 429 przy logowaniu lub rejestracji pokazuje prośbę
o odczekanie minuty przed kolejną próbą.

## Uruchomienie

Backend: wykonaj instrukcje z `../backend/README.md`, zastosuj migracje i uruchom
`uvicorn app.main:app --reload` w katalogu `backend/`.

Frontend:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev -- --host localhost --port 5173
```

Nie nadpisuj istniejącego `.env`. Konfiguracja:

```ini
VITE_API_URL=http://localhost:8000
```

Po zmianie konfiguracji zrestartuj Vite. `.env` jest ignorowany przez główny
`.gitignore`; `.env.example` jest wersjonowany. Adres ma być bazowym URL bez `/auth`.
Otwórz `http://localhost:5173` i konsekwentnie używaj `localhost` dla obu serwerów.
CORS backendu musi dopuszczać origin frontendu z credentials.

## Pliki

- `src/api/auth.ts`: typy requestów/użytkownika, register/login/me/logout,
  `credentials: "include"`, czytelne komunikaty błędów HTTP i połączenia.
- `src/auth/AuthProvider.tsx`: użytkownik w pamięci React, sprawdzenie sesji przy
  starcie, ponowienie sprawdzenia, logowanie i wylogowanie.
- `src/App.tsx`: podłączenie providera.
- `src/components/auth/LoginForm.tsx`: request logowania, błędy i blokada wysyłania.
- `src/components/auth/RegisterForm.tsx`: request rejestracji, walidacja roli/emaila,
  powtórzenie hasła tylko po stronie formularza, brak automatycznego logowania.
- `src/components/auth/FormField.tsx`: blokowanie pola podczas requestu.
- `src/pages/AuthPage.tsx`: komunikat po rejestracji, przełączenie do logowania,
  potwierdzenie sesji i przycisk logout; bez dashboardu i przekierowań.
- `src/styles/auth.css`: kolor błędów, stan disabled, odstęp przy przycisku logout.
- `.env.example`: konfiguracja URL API.

## Flow

1. Start/odświeżenie: `GET /auth/me` z cookie. HTTP 401 oznacza brak sesji i pokazuje
   formularze. HTTP 200 zapisuje publiczne dane użytkownika w stanie React i pokazuje
   panel zgodny z rol? oraz wylogowanie. Błąd połączenia pokazuje komunikat i przycisk ponowienia.
2. Rejestracja: `POST /auth/register` wysyła `login`, `password`, rolę `STUDENT` lub
   `TEACHER` oraz email (dla ucznia pusty email jest `null`). Nauczyciel wymaga emaila.
   Sukces przełącza formularz na logowanie i pokazuje potwierdzenie. Nie tworzy sesji.
3. Logowanie: `POST /auth/login`, następnie `GET /auth/me`. Backend ustawia cookie,
   przeglądarka automatycznie je wysyła. Dopiero po potwierdzeniu sesji dane użytkownika
   trafiają do stanu aplikacji.
4. Logout: `POST /auth/logout`. Po sukcesie stan użytkownika jest czyszczony i pokazuje
   się formularz logowania. Przy błędzie dane pozostają w stanie i można ponowić logout.

Frontend nie odczytuje JWT i nie zapisuje auth w localStorage/sessionStorage.
Istniejący zapis preferencji motywu w localStorage pozostaje niezależny od auth.
Zmiana trybu formularza i ponowne wysłanie są blokowane na czas requestu.
Backend zwraca jeden błąd 409 dla konfliktu loginu lub emaila, więc UI pokazuje:
„Ten login lub adres e-mail jest już zajęty”. Błędy walidacji są pokazane po polsku;
UI nie wyświetla surowych wyjątków ani wartości haseł z odpowiedzi walidacyjnych.

## Ręczny test end-to-end

1. Uruchom oba serwery. W DevTools → Network sprawdź `/auth/me`: 401 przed logowaniem
   jest oczekiwany. Sprawdź formularze w light i dark mode.
2. Zarejestruj ucznia z nowym loginem bez emaila. Powinno pojawić się potwierdzenie
   w formularzu logowania. Sesja nie jest tworzona.
3. Spróbuj zarejestrować ten sam login, a następnie osobny login z już zajętym emailem.
   Oba przypadki mają pokazać czytelny błąd konfliktu.
4. Wybierz nauczyciela. Brak emaila powinien blokować wysłanie; poprawny email pozwala
   utworzyć konto. Nie ma zatwierdzania przez administratora.
5. Zaloguj się błędnym hasłem, a następnie poprawnym. Po sukcesie Network pokazuje
   `/auth/login` i `/auth/me`, a ekran pokazuje panel zgodny z rol? oraz przycisk wylogowania.
6. W DevTools → Application → Cookies sprawdź `access_token`: HttpOnly i SameSite=Lax.
   Lokalnie Secure jest wyłączone. Token nie występuje w odpowiedziach JSON ani storage.
7. Odśwież stronę. `/auth/me` przywraca stan użytkownika na podstawie cookie.
8. Kliknij „Wyloguj się”. Cookie znika, formularz logowania wraca. Odśwież stronę:
   użytkownik pozostaje wylogowany.
9. Zatrzymaj backend. Spróbuj logowania/rejestracji: pojawia się komunikat o połączeniu,
   przycisk odblokowuje się po błędzie. Uruchom backend ponownie i ponów request.
10. Włącz throttling w Network: przyciski pokazują stan ładowania, ponowny submit
    i przełączanie formularza są zablokowane. Sprawdź również błąd logout przy
    zatrzymanym backendzie — stan zalogowania pozostaje do skutecznego wylogowania.

Walidacja kompilacji:

```bash
npm run build
```

## Kopiowanie zadań

„Utwórz kopię” jest dostępne na liście dla własnych i publicznych zadań,
w edytorze zapisanego własnego zadania oraz w szczegółach katalogu publicznego.
Akcja tworzy wersję roboczą przez `POST /teacher/tasks/{id}/copy` i przenosi do jej
edytora. Edytor pokazuje identyfikator pierwotnego zadania i jego autora, również
przy kolejnych kopiach. Niezapisane zmiany należy zapisać przed kopiowaniem.
Błąd nie opuszcza bieżącego ekranu; podczas żądania przycisk jest zablokowany.
Serwer weryfikuje uprawnienia niezależnie od widoczności akcji w interfejsie.
Szczegóły: [kopiowanie i adaptowanie](../docs/task-copy.md).

## Markdown w treściach zadań

Opis, instrukcje i teoria są zapisywane jako tekst Markdown. Formularz zachowuje
składnię i wcięcia kodu; zmiana renderowania nie wymaga migracji bazy ani zmiany API.
Wspólny `TaskMarkdown` formatuje treści w widoku ucznia, opisach katalogu,
podglądzie recenzji publikacji i poleceniach przy ocenianiu rozwiązań.

Przycisk „Podgląd” w formularzu tworzenia i edycji otwiera okno z bieżącym tytułem,
metadanymi, opisem, poleceniem, teorią i kodem startowym tylko do odczytu.
Podgląd działa również przed zapisaniem zadania i uwzględnia niezapisane zmiany.
Podgląd i ekran ucznia korzystają z tego samego `StudentTaskView` oraz tych samych stylów:
nagłówka, oznaczeń, kolumn z materiałami i kodem, danych wejściowych, wyniku oraz testów.
Podpowiedzi są odsłaniane kolejno przez wspólny `StudentTaskHintsView`; w podglądzie
odbywa się to lokalnie, na aktualnej liście formularza, bez zapisu wykorzystania.
Przyciski zapisu, uruchamiania, sprawdzania i wysyłania pozostają widoczne i wyłączone.
Kod i dane wejściowe w podglądzie są tylko do odczytu; nie powstaje draft ucznia.
Zamknięcie przyciskiem lub Escape przywraca formularz i fokus, bez zapisywania danych.

Obsługiwane są nagłówki, pogrubienie, kursywa, listy (również numerowane i zagnieżdżone),
kod inline, bloki kodu, cytaty i bezpieczne linki. Przykład:

````markdown
## Polecenie

**Wypisz** liczby, korzystając z `range()`:

1. Wczytaj dane.
2. Oblicz wynik.

```python
for i in range(3):
    print(i)
```
````

Zwykły tekst nadal działa; zachowujemy podziały wierszy w akapitach. Bloki kodu
zachowują wcięcia i mają przewijanie poziome. Style korzystają z kolorów bieżącego motywu.

Renderer używa [react-markdown](https://github.com/remarkjs/react-markdown#security)
bez pluginów interpretujących HTML i bez `dangerouslySetInnerHTML`. Surowy HTML jest
wyświetlany jako tekst. Lista dozwolonych elementów obejmuje wyłącznie formatowanie;
obrazki i osadzane dokumenty nie są renderowane. Domyślna transformacja URL blokuje
niebezpieczne protokoły, m.in. `javascript:`, `vbscript:` i `data:`.
Testy obejmują formatowanie, próby XSS oraz tworzenie i edycję z zachowaniem Markdown.

## Komunikaty operacji

Komponent `components/Notice.tsx` ujednolica komunikaty w panelach nauczyciela,
ucznia, administratora oraz formularzach logowania. Warianty: `saving`, `success`,
`error`, `warning`, `info`. Komunikat umieszczamy przy operacji; przyciski ponowienia
mogą być jego zawartością. Pusta treść nie tworzy panelu. Błędy mają rolę `alert`,
pozostałe komunikaty `status`; statyczne objaśnienia używają `live={false}` (rola `note`).
Ikony rozróżniają stany niezależnie od koloru. Style korzystają ze zmiennych obu
motywów, zawijają treść i przyciski na małych ekranach oraz respektują ograniczenie
animacji. Komunikaty pozostają w układzie strony, bez nakładek i automatycznego znikania.

Prezentacja korzysta z istniejących stanów żądań. Ostrzeżenia o niezapisanych zmianach
obejmują edytor zadania, kod ucznia, notatkę nauczyciela i komentarze recenzji.
Mechanizmy zapisywania, walidacji, kolejkowania i ponawiania operacji pozostają bez zmian.

## KAN-22: routing i role

Szczeg??y ochrony tras, konfiguracja hostingu SPA i scenariusze test?w dla wszystkich
r?l oraz braku sesji: [docs/KAN-22.md](../docs/KAN-22.md).
