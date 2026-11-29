# Baza danych

Vaultly używa `expo-sqlite`. Przy otwarciu włącza WAL i klucze obce, a następnie stosuje jawne migracje w transakcji. Migracje działają na tym samym połączeniu, na którym ustawiono klucz SQLCipher; transakcja wyłączna Expo otwiera osobne połączenie, które wymagałoby niezależnego ustawienia klucza. Wersje zapisuje tabela `schema_migrations`.

Pierwsza migracja tworzy `vault_metadata`, `vault_entries`, `categories` i `settings`. Druga dodaje osobny tag uwierzytelniający opakowanego Vault Key. Poufne pola wpisu nie mają osobnych kolumn tekstowych: rekord zawiera `encrypted_payload`, nonce, opcjonalny tag uwierzytelniający i wersję kryptografii. `deleted_at` oraz `sync_version` przygotowują model pod przyszłą synchronizację.

SQLite używa SQLCipher do szyfrowania całej bazy. Klucz SQLCipher jest wyprowadzany z hasła głównego przez Argon2id i przechowywany w systemowym SecureStore, aby aplikacja mogła otworzyć bazę przed ekranem odblokowania. Poufne pola nadal mają dodatkowe szyfrowanie AES-256-GCM na poziomie aplikacji. Do SQL należy przekazywać dane przez parametry zapytań.

## Eksport kopii

Opcja **Ustawienia → Kopia zapasowa** tworzy plik `.vaultly` i udostępnia go przez systemowe menu udostępniania. Plik zawiera zaszyfrowaną kopię bazy SQLCipher oraz jawne parametry KDF (algorytm, sól i parametry Argon2id), ale nie zawiera klucza ani hasła. Hasło główne jest wymagane do wyprowadzenia klucza.

Ustawienia pozwalają również wyeksportować listę haseł do pliku JSON. Zawiera on nazwy, loginy, hasła, adresy URL, notatki, daty utworzenia i informację o ulubionych wpisach w postaci jawnej, bez szyfrowania. Należy chronić taki plik przed dostępem innych osób i usunąć go po użyciu.

Plik w tym samym formacie można zaimportować z ustawień. Wpisy o tej samej nazwie są porównywane także po loginie, haśle, adresie URL, notatkach, dacie utworzenia i statusie ulubionego: identyczne są pomijane, a różniące się są dodawane jako nowe wpisy.

Podczas pierwszej konfiguracji można wybrać **Przywróć kopię zapasową**, wskazać plik `.vaultly` i podać hasło główne. Aplikacja weryfikuje kopię i hasło przed zapisaniem jej do lokalnej bazy. Import jest dostępny wyłącznie, gdy lokalny sejf nie istnieje. Starsze pliki `.db` nie zawierają parametrów KDF i nie są przenośne; należy utworzyć nową kopię `.vaultly`.

Starsza, niezaszyfrowana baza SQLite nie jest automatycznie konwertowana. Próba odblokowania jej zostanie zablokowana z komunikatem, a plik pozostanie niezmieniony. `PRAGMA rekey` nie służy do szyfrowania zwykłej bazy SQLite; bezpieczna migracja wymagałaby utworzenia i zweryfikowania nowego pliku SQLCipher przed przełączeniem aplikacji.

## Reset danych

Opcja **Ustawienia → Usuń dane aplikacji** usuwa wpisy sejfu, kategorie, ustawienia i metadane sejfu, wyłącza biometrię, czyści schowek i tymczasowe pliki kopii w cache oraz resetuje ustawienia aplikacji. Po usunięciu danych aplikacja wykonuje checkpoint WAL i `VACUUM`, a następnie zmienia klucz SQLCipher, unieważniając poprzedni klucz. Tabela `schema_migrations` jest zachowywana, ponieważ opisuje strukturę bazy, a nie dane użytkownika. SecureStore przechowuje wyłącznie nowy losowy klucz potrzebny do ponownego otwarcia pustej, zaszyfrowanej bazy. Kopie zapisane poza aplikacją nie są usuwane.

Jeśli checkpoint, `VACUUM` albo rotacja klucza zawiedzie, reset zgłasza błąd zamiast raportować sukces. Oczekująca rotacja jest odtwarzana podczas następnej inicjalizacji bazy.
