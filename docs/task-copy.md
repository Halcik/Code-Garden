# Kopiowanie i adaptowanie zadań

`POST /teacher/tasks/{task_id}/copy` tworzy niezależną wersję roboczą i zwraca
`TaskResponse` z kodem 201 oraz `Cache-Control: no-store`. Payload jest pusty;
próby podania autora, statusu lub źródła są odrzucane. Operacja wymaga aktywnego,
zatwierdzonego nauczyciela i stosuje istniejącą kontrolę Origin.

Można kopiować własne zadania w dowolnym stanie, również archiwalne, oraz cudze
zadania `PUBLISHED`, które nie są zarchiwizowane. Pozostałe źródła i nieistniejące ID
zwracają 404. Sam dostęp do recenzji publikacji lub zarządzania przypisaniami
cudzego niepublicznego zadania nie uprawnia do jego kopiowania. Administrator i uczeń
nie otrzymują uprawnień nauczyciela do tej operacji.

Kopia ma nowy identyfikator, autora wykonującego operację, status `DRAFT`,
`is_archived=false`, rundę publikacji 0 i pustą datę zgłoszenia. Tytuł otrzymuje
dopisek „ (kopia)” z zachowaniem limitu 200 znaków. Zachowywane są pozostałe
właściwości: temat, trudność, typ, szacowany czas, opis, instrukcje, teoria, kod
startowy, wersja Pythona i limity wykonania. Markdown i wcięcia pozostają bez zmian.

Każdy test i podpowiedź otrzymują własny identyfikator i powiązanie z kopią.
Konfiguracje JSONB są kopiowane głęboko; pozycje, również z lukami, i widoczność
testów pozostają takie jak w źródle. Przy remisie pozycji odczyt stosuje ID.
Nie przenosimy przypisań, draftów, oddań, wyników, wykorzystanych podpowiedzi,
recenzji rozwiązań ani historii publikacji. Student API nadal nie zwraca definicji
testów, ukrytych konfiguracji i metadanych pochodzenia.

Odczyt i zapis kopii odbywa się w jednej transakcji. Źródło jest blokowane tak samo
jak przy edycji dzieci, archiwizacji i zmianach publikacji, co zapewnia spójny
zestaw treści, testów i podpowiedzi. Niepowodzenie zapisu dziecka wycofuje całą kopię.
Edycja kopii nie wpływa na źródło; kopia przechodzi zwykłe przygotowanie do `READY`,
przypisywanie i proces publikacji z niezależnymi recenzjami.

Pochodzenie opisuje opcjonalne `Task.source_task_id` z FK `RESTRICT`. W zwykłym
zadaniu jest NULL; w kopii wskazuje **pierwotne zadanie**, również po kopiowaniu kopii.
Nie śledzimy osobno pośrednich wersji. FK chroni źródło przed usunięciem,
ale nie przyznaje prawa do jego odczytu ani edycji. API aktualizacji i tworzenia
nie pozwala ustawiać tego pola. Informację o pierwotnym autorze odczytujemy przez
`source_task.author_id`; źródłowy autor zadania nie jest edytowalny w API.
`source_author_id` i `source_author_login` w odpowiedzi nauczyciela są polami
wyliczanymi, bez dodatkowych kolumn w bazie. Login jest bieżącą nazwą autora.

Interfejs udostępnia „Utwórz kopię” na liście, w edytorze zapisanego własnego zadania
i szczegółach katalogu publicznego. Po sukcesie otwiera edytor nowego draftu
i pokazuje jego pochodzenie. W edytorze należy najpierw zapisać zmiany, aby kopia
obejmowała aktualną treść. Błąd zachowuje ekran źródłowy i umożliwia ponowienie;
kliknięcia podczas trwającej operacji nie tworzą kolejnych żądań.

Testy `test_task_copy.py` obejmują uprawnienia, wszystkie stany źródła, archiwizację,
pochodzenie wielokrotnych kopii, niezależność treści, dzieci i historii, przypisanie,
publikację, ochronę ukrytych testów i wycofanie nieudanego zapisu. Test migracji
sprawdza zachowanie istniejących danych, constraints i bezpieczny downgrade.
Testy frontendu obejmują akcje własne/publiczne, odmowę dla cudzych prywatnych zadań,
nawigację, atrybucję, błędy, ponowienie i anulowanie żądania po opuszczeniu ekranu.
