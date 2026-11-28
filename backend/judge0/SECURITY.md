# Granica bezpieczeństwa Judge0

Kod uczniów jest niezaufany. Zakładamy próby odczytu sekretów, dostępu do sieci,
wyczerpania zasobów oraz wykorzystania błędu isolate, Judge0 lub kernela.
Przejęcie uprzywilejowanego workera oznacza potencjalne przejęcie jego hosta.
Kontener ani osobna sieć Docker nie są wystarczającą granicą tego zagrożenia.

## Uprawnienia i ich zakres

| Usługa | Uprawnienia | Uzasadnienie |
| --- | --- | --- |
| API | użytkownik judge0, privileged=false, cap_drop=ALL, no-new-privileges | HTTP, kolejka, migracje i rejestr języków nie wymagają root ani cgroups. Osobny target `server` usuwa sudo i isolate; start omija cron oraz upstream `sudo tee`. |
| Worker | privileged=true, prywatna przestrzeń cgroup, setuid isolate | Obecny adapter tworzy namespaces, mounty i cgroups, zmienia UID/GID, przygotowuje pliki sandboxa i zabija procesy innego UID. Zachowuje konfigurację sprawdzoną z isolate 1/v1 oraz isolate 2.6/v2. |
| PostgreSQL i Redis Judge0 | zwykłe uprawnienia kontenerów, brak publikowanych portów | Przechowują wyłącznie kolejkę, kod i wyniki Judge0; nie bazę aplikacji. |

Isolate używa root do przygotowania sandboxa, potem przełącza program na UID
z puli 60000+. Setuid jest mechanizmem projektu, nie dowodem podatności.
`SYS_ADMIN` jest potrzebne do mountów i namespaces, `SETUID`/`SETGID` do zmiany
tożsamości, a operacje własności plików, sygnałów i limitów wymagają dalszych
uprawnień zależnych od ścieżki wykonania. To analiza operacji, **nie zweryfikowana
minimalna lista capabilities**. Nie zastępujemy `privileged` zgadywaną listą ani
`seccomp=unconfined`: nie mamy potwierdzonego przenośnego wariantu dla obu cgroups.

Worker w v2 zapisuje tylko własne cgroupfs w prywatnej przestrzeni. Skrypt
`setup-cgroups.sh` przenosi procesy runtime do podgrupy i włącza cpu/cpuset/memory;
brak kontrolerów blokuje start. Nie dodajemy bind mountu cgroups hosta.
`no-new-privileges` na workerze zablokowałoby sudo/setuid używane przez obecny
startup i isolate. Nie ustawiamy read-only rootfs workera, bo zapisuje m.in.
konfigurację, stan cron i katalogi isolate. Dalsze ograniczenie wymaga osobno
sprawdzonego wdrożenia z delegacją cgroups i zmianą bootstrapu.

API wymusza `ENABLE_WAIT_RESULT=false` po odczycie konfiguracji operatora.
To istotne: upstream `wait=true` wywołuje `IsolateJob.perform_now` w API.
Usunięte są też opcje kompilatora i argumentów polecenia w API. API i worker
mają tylko read-only mount konfiguracji; brak docker.sock, urządzeń i bindów
danych aplikacji. Jedynym wolumenem danych jest PostgreSQL Judge0.
Wewnętrzna sieć Compose nie daje workerowi, Redisowi i PostgreSQL wyjścia do
Internetu. API ma dodatkowy bridge do publikacji portu wyłącznie na
127.0.0.1:2358; jego egress ogranicza zewnętrzny firewall VM. Sandbox dodatkowo ma osobną przestrzeń
sieciową, nieuprzywilejowany UID, read-only biblioteki i limity CPU/pamięci/czasu.

## Wdrożenie produkcyjne

1. Przygotuj dedykowaną, odtwarzalną VM Linux amd64 z Dockerem i kontrolerami
   cgroups. Na niej uruchamiaj **wyłącznie** ten stos Judge0. Baza aplikacji,
   backend, backupy, JWT, klucze chmurowe i repozytoria aplikacji mają być poza VM.
   Oddzielny daemon Docker na tym samym kernelu nie spełnia tego wymagania.
   Hypervisor może być wspólny, ale aplikacja nie może działać w VM sandboxa.
2. Firewall poza VM: wejście SSH tylko z hosta aplikacji/administratora;
   brak publicznego 2358, 5432 i 6379. Zablokuj inicjowanie połączeń z VM do
   sieci aplikacji, baz danych, metadata cloud i Internetu. Pozwól na odpowiedzi
   istniejącego tunelu. Obrazy aktualizuj w kontrolowanym oknie utrzymaniowym.
   Reguły w VM mogą zostać zmienione po jej przejęciu, więc nie wystarczają.
3. W VM utwórz osobną konfigurację przez `python3 init_env.py`; nie kopiuj
   `backend/.env`. Nie używaj sekretów Judge0 w innych usługach.
   Buduj i uruchom z katalogu `backend/judge0`:

   ```sh
   docker compose -f compose.yaml -f compose.production.yaml build server worker
   docker compose -f compose.yaml -f compose.production.yaml up -d --wait --wait-timeout 180
   ```

4. Na hoście aplikacji skonfiguruj tunel SSH z
   [deploy/judge0-tunnel.service](deploy/judge0-tunnel.service). Zastąp nazwę
   hosta, utwórz lokalnego użytkownika z kluczem i przypiętym `known_hosts`.
   Po stronie VM ogranicz konto SSH do local forwarding i celu
   `PermitOpen 127.0.0.1:2358`; wyłącz PTY, agent forwarding, X11 oraz sesje shell
   (`MaxSessions 0`). Sprawdź `sshd -t` przed przeładowaniem. Ustaw w backendzie
   `JUDGE0_URL=http://127.0.0.1:2358`; mapping języków odczytaj narzędziem smoke.
5. Wykonaj poniższe testy przez tunel i sprawdź firewall z obu hostów.
   Pliki Compose i etykiety nie tworzą VM ani nie dowodzą tej separacji.
   Wdrożenie współdzielące host z aplikacją nie jest wspierane produkcyjnie.

`compose.production.yaml` ogranicza zasoby usług. Są to budżety całych usług,
odrębne od limitów pojedynczego programu; dostosuj je do liczby workerów.
Rozwój lokalny może używać wspólnego Docker Desktop wyłącznie z zaufanym kodem
testowym. `npm run dev` nie jest konfiguracją dla publicznych użytkowników.

## Walidacja i pozostałe ryzyko

```sh
python3 smoke_test.py --url http://127.0.0.1:2358 --check-limits
docker compose exec server sh -c 'id; grep -E "CapEff|NoNewPrivs" /proc/self/status; if command -v sudo || command -v isolate; then exit 1; fi'
docker inspect --format '{{.HostConfig.Privileged}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}}' code-garden-judge0-server-1
```

Smoke sprawdza wszystkie cztery interpretery, limit CPU i pamięci, brak dostępu
do konfiguracji/sekretów/gniazda Docker/cgroups, read-only `/usr`, zapisywalny
katalog zadania, nie-root UID i zerowe efektywne capabilities kodu ucznia,
izolowaną sieć oraz odrzucenie `wait=true` w API. Samo HTTP smoke nie dowodzi
braku możliwości ucieczki ani właściwej topologii hostów. Testy unit narzędzia
nie zastępują testu na rzeczywistym Dockerze docelowego systemu.

Walidacja lokalna 2026-11-28: Docker Desktop 4.43.1 / Engine 28.3.0,
Linux amd64, cgroups v2. Build obu targetów i smoke `--check-limits` przeszły
dla CPython 3.11–3.14. API: UID 1000, `CapEff=0`, `NoNewPrivs=1`,
`Privileged=false`; brak sudo/isolate. Testy narzędzia, adaptera wykonania
i rzeczywistego analizatora strukturalnego: 62 passed. Próba bootstrapu
cgroups jako root bez `privileged` zatrzymała się na read-only cgroupfs.
Nie zweryfikowano produkcyjnej VM/firewalla ani wariantu cgroups v1 po zmianie.

Po przejęciu VM zakładamy utratę kodu i wyników Judge0 oraz możliwość ich
fałszowania. Zatrzymaj przyjmowanie zadań, odtwórz VM z obrazu, wymień sekrety
Judge0 i klucze tunelu, sprawdź logi aplikacji. Nie traktuj wyniku sandboxa jako
zaufanego kodu. Utrzymuj kernel, Docker, Judge0/isolate i obrazy bazowe;
przypięcie wersji pozwala odtwarzać build, ale nie zapewnia aktualności poprawek.
Upstreamowe Ruby 2.7/Buster/PostgreSQL 13/Redis 6 wymagają osobnej modernizacji;
ta zmiana nie usuwa ich ryzyka utrzymaniowego.

Źródła analizy:
- [Isolate 2.6: instalacja, setuid, cgroups i kontenery](https://github.com/ioi/isolate/blob/v2.6/isolate.1.txt)
- [Judge0 1.13.1: synchroniczne wykonanie](https://github.com/judge0/judge0/blob/v1.13.1/app/controllers/submissions_controller.rb)
- [Upstream bootstrap API](https://github.com/judge0/judge0/blob/v1.13.1/scripts/server)
- [Upstream cron entrypoint](https://github.com/judge0/judge0/blob/v1.13.1/docker-entrypoint.sh)
