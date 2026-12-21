# CareerBridge — Phase 1: Foundation & Recovery Raporu

**Tarih:** 20 Aralık 2026  
**Dal:** `engineering/phase-1-stabilization`  
**Başlangıç commit'i:** `14078802a33fd39322caad83fe1854862861101b` (`main` ile aynı; `main` üzerinde değişiklik yapılmadı)  
**Durum:** Phase 1 onarımı ve Phase 1.1 sertleştirmesi tamamlandı; değişiklikler inceleme için working tree'de bırakıldı (commit/push/merge yapılmadı).

> **Ortam notu:** İstenen `D:\dev\careerbridge` yolu bu makinede mevcut değildi. Çalışma, oturumun sağladığı ve aynı repository/branch'i içeren `C:\Users\PC\careerbridge` çalışma alanında yürütüldü. Production veritabanına, gerçek kullanıcı verisine veya production secret'larına erişilmedi; ücretli servis kullanılmadı.

---

## 1. Başlangıç durumu (Baseline)

### 1.1 Araçlar ve ortam

| Araç           | Sürüm / durum                                                            |
| -------------- | ------------------------------------------------------------------------ |
| Node.js        | `v24.22.3` (yerel; `.nvmrc` ve CI `22.23.1`)                             |
| npm            | `11.19.1`                                                                |
| Git            | `2.56.0.windows.4`                                                       |
| Docker         | `29.10.1` (Docker Compose `v5.8.1`)                                      |
| GitHub CLI     | `gh` kimliği doğrulanmış, yalnızca read-only inceleme yapıldı            |
| Repository     | `tahagurvardar/careerbridge`, `origin` HTTPS                             |
| Başlangıç dalı | `engineering/phase-1-stabilization` (`main` = `origin/main` = `1407880`) |

### 1.2 Başlangıç komut sonuçları

| Komut                              | Çıkış kodu | Sonuç                                                                                                                         |
| ---------------------------------- | ---------: | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                           |          0 | Başarılı; 1021 paket kuruldu, `postinstall` Prisma Client 7.8.0 üretti                                                        |
| `npm audit --json`                 |          0 | **47 açık**: 5 critical, 20 high, 20 moderate, 2 low (7 doğrudan, 40 transitif). `npm ci` özeti 46 gösterdi (moderate farkı). |
| `npm test`                         |          0 | 50 test dosyası, 434 test geçti                                                                                               |
| `npm run lint`                     |          0 | Temiz                                                                                                                         |
| `npm run typecheck`                |          0 | Temiz (`next typegen` + `tsc --noEmit`)                                                                                       |
| `npm run format:check`             |          0 | Temiz                                                                                                                         |
| `npm run build`                    |          0 | Production build başarılı (CI ortam değişkenleriyle)                                                                          |
| `npx prisma validate` / `generate` |          0 | Şema geçerli, client üretildi (7.8.0)                                                                                         |
| Integration testleri (uzak DB)     |          — | Lokal ortamda çalıştırılmadı; CI'da harici Neon bağımlılığı nedeniyle başarısız                                               |

**CI arızası kanıtı:** `gh run view 37548533124 --log-failed` (read-only) çıktısında integration job'ı `prisma migrate deploy` adımında şu hatayla duruyordu:

```text
Datasource "db": PostgreSQL database "neondb" ... at "ep-wandering-salad-asoq6sni-pooler.c-4.eu-central-1.aws.neon.tech"
Error: P1001: Can't reach database server at `ep-wandering-salad-asoq6sni-pooler.c-4.eu-central-1.aws.neon.tech:5432`
```

Kullanıcı raporundaki "2 kritik / 23 yüksek / 9 orta" geçmiş log özeti ile güncel `npm audit` çıktısı farklıdır; bu raporda güncel ve tekrar üretilebilir `npm audit --json` sonucu (47 açık) esas alınmıştır.

---

## 2. Değiştirilen dosyalar

Tüm değişiklikler yalnızca `engineering/phase-1-stabilization` dalındaki working tree'dedir.

| Dosya                                              | Durum                          | Amaç                                                                                                                                         |
| -------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`                         | Değişti                        | Harici test DB kaldırıldı; geçici PostgreSQL service container + health check + synthetic DB guard + sonuç doğrulaması + audit adımı eklendi |
| `compose.yaml`                                     | Yeni                           | Loopback'e bağlı, `tmpfs` üzerinde çalışan, health check'li tek kullanımlık PostgreSQL test container'ı                                      |
| `scripts/synthetic-test-database.ts`               | Yeni                           | Migration/test hedefinin yalnızca loopback ve `_test` son ekli veritabanı olmasını zorlayan guard (CLI + modül)                              |
| `scripts/run-local-integration-tests.ts`           | Yeni                           | Lokal Docker test ortamını uçtan uca kuran/çalıştıran/temizleyen script                                                                      |
| `scripts/assert-integration-results.mjs`           | Yeni                           | Vitest JSON raporundan 16 integration dosyasının tamamının çalıştığını ve 0 testin atlandığını doğrular                                      |
| `tests/support/integration-global-setup.ts`        | Yeni                           | Integration Vitest projesi için zorunlu global setup; eksik opt-in/DB/synthetic olmayan URL'de yüksek sesle hata verir                       |
| `tests/operations/synthetic-test-database.test.ts` | Yeni                           | Guard, global setup, compose ve config sözleşmeleri için 10 unit test                                                                        |
| `tests/operations/workflows.test.ts`               | Değişti                        | Workflow contract testleri yeni synthetic service-container güvenlik modeline güncellendi (6 → 8 test)                                       |
| `vitest.config.ts` → `vitest.config.mts`           | Yeniden adlandırıldı           | Vite 8'in ESM/CJS config uyarısını giderir; davranış aynı                                                                                    |
| `vitest.integration.config.ts` → `.mts`            | Yeniden adlandırıldı + değişti | `globalSetup` zorunlu kılındı; sessiz skip engellendi                                                                                        |
| `package.json`                                     | Değişti                        | Bağımlılık güncellemeleri, `overrides`, Prisma uyumlu `engines`, `test:integration:local` script'i                                           |
| `package-lock.json`                                | Değişti                        | Yeni güvenli sürümler için lockfile yeniden üretildi                                                                                         |
| `.env.example`                                     | Değişti                        | Testing bölümünde synthetic `_test` DB ve lokal Docker yönlendirmesi açıklandı                                                               |
| `README.md`                                        | Değişti                        | Node sürüm gereksinimi, lokal Docker test komutu, CI ve integration skip/DB güvenlik davranışı dokümante edildi                              |
| `docs/architecture.md`                             | Değişti                        | Integration testlerinin zorunlu opt-in/global setup ve synthetic loopback DB modeli güncellendi                                              |
| `docs/audits/phase-1-foundation-report.md`         | Yeni                           | Bu rapor                                                                                                                                     |

---

## 3. Kapatılan güvenlik açıkları

### 3.1 Sonuç özeti

| Kapsam                                             | Başlangıç                                         | Son durum           |
| -------------------------------------------------- | ------------------------------------------------- | ------------------- |
| Tüm bağımlılıklar (`npm audit`)                    | 47 açık: 5 critical, 20 high, 20 moderate, 2 low  | **0 açık** (exit 0) |
| Production bağımlılıkları (`npm audit --omit=dev`) | Aynı ağaçtaki production açıkları dahil           | **0 açık** (exit 0) |
| Doğrudan / transitif                               | 7 doğrudan paket, 40 transitif paket etkilenmişti | 0 / 0               |

`npm audit fix --force` **kullanılmadı**. Audit'in önerdiği `prisma@6.12.0` gibi major downgrade'ler reddedildi; bunun yerine uyumlu aralıklarda doğrudan yükseltme ve hedefli override uygulandı.

### 3.2 Doğrudan bağımlılık güncellemeleri

| Paket                                            | Önce      | Sonra      | Kapatılan kritik/yüksek bulgu örneği                                                                                 |
| ------------------------------------------------ | --------- | ---------- | -------------------------------------------------------------------------------------------------------------------- |
| `next` / `eslint-config-next`                    | `16.2.10` | `16.5.3`   | Next.js middleware/proxy bypass, Server Actions DoS/SSRF/RCE, cache poisoning, sharp/postcss zinciri (critical/high) |
| `better-auth`, `@better-auth/prisma-adapter`     | `1.6.23`  | `1.7.31`   | OAuth proxy ile hesap ele geçirme, OAuth state/Magic Link karışması, rate-limit aşımı (critical/low)                 |
| `prisma`, `@prisma/client`, `@prisma/adapter-pg` | `7.8.0`   | `7.10.1`   | Prisma CLI zincirindeki `mysql2`, `@prisma/config`, `@prisma/dev`, `valibot` bulguları (high/moderate)               |
| `zod`                                            | `4.4.3`   | `4.6.7`    | Büyük constrained collection doğrulamasında bellek tükenmesi (high)                                                  |
| `vitest`                                         | `4.1.10`  | `4.1.12`   | `@vitest/mocker` path traversal / dosya okuma ve kod enjeksiyonu (moderate)                                          |
| `shadcn` (dev aracı)                             | `4.13.0`  | `4.24.1`   | `postcss`, `ts-morph`, `undici`, `systeminformation`, MCP SDK zinciri (high/moderate)                                |
| `overrides.postcss`                              | `8.5.16`  | `8.5.35`   | PostCSS arbitrary `.map` dosya ifşası / path traversal (high)                                                        |
| `overrides.@hono/node-server`                    | `1.19.13` | Kaldırıldı | Yeni Prisma/shadcn ağacında paket artık gelmiyor; eski sabit override kaldırıldı                                     |
| `overrides.effect` (yeni)                        | `3.20.0`  | `3.22.6`   | `effect` Schema.TemplateLiteral ReDoS (high; audit downgrade önerisini önlemek için hedefli override)                |

### 3.3 Lockfile yenilemesiyle kapanan öne çıkan transitif bulgular

- `vite 8.1.4 → 8.4.4` (critical: launch-editor / dev server RCE ve dosya sistemi bulguları)
- `cross-spawn 7.0.6 → 7.1.2` (critical: Windows komut enjeksiyonu)
- `proxy-addr 2.0.7 → kaldırıldı` (critical: IPv4-mapped IPv6 IP spoofing; express zinciri güncellendi)
- `sharp 0.34.5 → 0.35.6` (high: libvips/libheif/librsvg)
- `fast-uri 3.1.3 → 3.1.9`, `ip-address 10.2.0 → 10.7.7`, `js-yaml 4.3.0 → 4.3.3`, `undici 7.28.0 → 7.30.5`, `systeminformation 5.31.17 → 5.33.36`, `source-map-js 1.2.1 → 1.3.0`, `semver 7.8.5 → 7.8.6` / `6.3.1 → 6.3.2`, `brace-expansion` güncel sürümleri, `browserslist 4.28.6 → 4.29.6`, `nanoid 3.3.16 → 3.3.20`, `minimatch 10.2.5 → 11.0.19`, `valibot 1.2.0 → 1.4.2`, `deepmerge-ts 7.1.5 → 8.0.2`, `mysql2 3.15.3 → 3.24.4`, `postcss-selector-parser 7.1.4 → 7.2.1`
- `hono`, `@hono/node-server`, `@modelcontextprotocol/sdk`, `body-parser`, `qs` eski shadcn 4.13.0 ağacından geliyordu; shadcn 4.24.1 ve Prisma 7.10.1 ile ağaçtan çıktı.

### 3.4 Node.js sürüm gereksinimi

`prisma@7.10.1` ve `@prisma/client@7.10.1` `engines.node` değeri `^20.19 || ^22.12 || >=24.0`. Proje `engines.node` değeri `>=20.9.0` idi ve Prisma'nın desteklemediği 20.9–20.18 / 22.0–22.11 aralıklarına izin veriyordu. `package.json` `engines.node` bu gerçek uyumluluk aralığına eşitlendi; `.nvmrc` (`22.23.1`) ve CI `NODE_VERSION` (`22.23.1`) bu aralığı zaten karşılıyor. README de güncellendi.

---

## 4. CI ve test ortamı onarımları

### 4.1 GitHub Actions integration job'ı

- `secrets.TEST_DATABASE_URL` ve tüm Neon/uzak veritabanı bağımlılığı kaldırıldı.
- Her CI çalıştırmasına özel `postgres:16-alpine` **service container** eklendi (`careerbridge_test` kullanıcı/DB, `5432:5432`).
- Container için `pg_isready -U careerbridge_test -d careerbridge_test` health check'i eklendi (5s interval, 5s timeout, 10 retry); GitHub Actions adımları container healthy olana kadar bekler.
- Migration öncesi `scripts/synthetic-test-database.ts` guard'ı çalıştırılıyor; yalnızca loopback host ve `_test` son ekli DB adı kabul ediliyor.
- `prisma validate` ve `prisma migrate deploy` yalnızca `DIRECT_URL: ${{ env.TEST_DATABASE_URL }}` (synthetic local URL) ile çalışıyor; job genelinde `DATABASE_URL` yok.
- Paylaşılan harici DB için gereken job-level concurrency serileştirmesi kaldırıldı; her job kendi izole container'ına sahip.
- Integration testleri `RUN_DATABASE_INTEGRATION_TESTS: "true"` ile çalıştırılıyor, JSON raporu üretiliyor ve `scripts/assert-integration-results.mjs` ile **16 dosyanın tamamının çalıştığı, 0 testin atlandığı ve hata olmadığı** doğrulanıyor.
- Quality job'a `npm audit --audit-level=high` güvenlik kapısı eklendi.

### 4.2 Sessiz atlamanın engellenmesi

- `vitest.integration.config.mts` içine zorunlu `globalSetup` eklendi. `RUN_DATABASE_INTEGRATION_TESTS !== "true"`, `TEST_DATABASE_URL` eksik, loopback değil, DB adı `_test` ile bitmiyor veya uygulama `DATABASE_URL`/`DIRECT_URL` ile aynıysa Vitest **sıfırdan farklı çıkış koduyla** durur.
- Bu davranış doğrulandı: ortam değişkenleri olmadan `npm run test:integration` **exit 1** verdi.
- CI ve lokal runner ayrıca JSON sonuç doğrulaması yaparak ileride eklenecek yanlışlıkla `describe.skip` kullanımlarını da yakalar.

### 4.3 Tekrar üretilebilir lokal Docker ortamı

- Yeni `compose.yaml`: `postgres:16-alpine`, `careerbridge_test` veritabanı, `127.0.0.1:${CAREERBRIDGE_TEST_DB_PORT:-55432}:5432` (varsayılan 55432, lokal PostgreSQL ile çakışmayı azaltır), `pg_isready` health check, `no-new-privileges`, veri için `tmpfs` (container kapanınca veri kaybolur).
- `npm run test:integration:local`:
  1. Container'ı başlatır ve health check'i bekler.
  2. Synthetic DB guard'ını doğrular.
  3. `prisma generate` ve synthetic DB'ye `prisma migrate deploy` çalıştırır.
  4. Integration testlerini verbose + JSON raporuyla çalıştırır.
  5. `assert-integration-results.mjs` ile 16 dosya / 0 skip doğrular.
  6. `finally` bloğunda container, volume ve network'ü kaldırır (`--keep` ile açık bırakılabilir).
- Çalıştırma sonunda `docker ps -a` üzerinde `careerbridge` adlı konteyner kalmadığı doğrulandı.

---

## 5. Test ve doğrulama sonuçları (final)

Tüm sonuçlar son değişikliklerden sonra temiz `npm ci` ile alınmıştır.

| Komut / doğrulama                                                                                                                                                       | Çıkış kodu | Gerçek sonuç                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                                                                                                |          0 | 983 paket kuruldu; `postinstall` Prisma Client 7.10.1 üretti; audit 0 açık                                                      |
| `npx prisma validate`                                                                                                                                                   |          0 | `The schema at prisma\schema.prisma is valid`                                                                                   |
| `npx prisma generate`                                                                                                                                                   |          0 | Prisma Client 7.10.1 → `src/generated/prisma`                                                                                   |
| Temiz synthetic DB'de migration (`npm run test:integration:local` içinde)                                                                                               |          0 | 15 migration `careerbridge_test` üzerine başarıyla uygulandı (disposable PostgreSQL 16)                                         |
| `npm test`                                                                                                                                                              |          0 | **51 test dosyası, 446 test geçti** (baseline: 50 / 434; +1 yeni test dosyası, +12 test: 10 guard/config + 2 workflow contract) |
| `npm run test:integration:local`                                                                                                                                        |          0 | **16 test dosyası, 179 test geçti, 0 skipped**; `assert-integration-results.mjs` doğruladı                                      |
| `npm run test:integration` (opt-in olmadan)                                                                                                                             |          1 | Beklenen başarısızlık: global setup `RUN_DATABASE_INTEGRATION_TESTS=true` istiyor                                               |
| CI adımları simülasyonu (`synthetic-test-database.ts` → `prisma validate` → `migrate deploy` → JSON reporter ile `test:integration` → `assert-integration-results.mjs`) |          0 | Tüm adımlar lokal Geçici PostgreSQL container'ında başarılı; 16 dosya / 179 test / 0 skip                                       |
| `npm run lint`                                                                                                                                                          |          0 | Temiz                                                                                                                           |
| `npm run typecheck`                                                                                                                                                     |          0 | Temiz (`next typegen` + `tsc --noEmit`)                                                                                         |
| `npm run format:check`                                                                                                                                                  |          0 | `All matched files use Prettier code style!`                                                                                    |
| `npm run build`                                                                                                                                                         |          0 | Production build başarılı                                                                                                       |
| `npm audit --audit-level=high`                                                                                                                                          |          0 | `found 0 vulnerabilities`                                                                                                       |
| `npm audit --omit=dev`                                                                                                                                                  |          0 | `found 0 vulnerabilities`                                                                                                       |

**Negatif güvenlik kontrolleri:**

- `DIRECT_URL=postgresql://...@ep-remote.neon.tech/careerbridge_test` → guard exit 1 (`non-loopback` reddi).
- `DIRECT_URL=postgresql://...@localhost:5432/prod` → guard exit 1 (`_test` adı reddi).

---

## 6. Teknik kararların gerekçeleri

1. **Service container + per-run izole DB:** Harici Neon test veritabanı erişilemezdi ve paylaşılan state/advisory lock çakışması (P1002) riski taşıyordu. Her CI çalıştırmasına özel, health check'li PostgreSQL container'ı harici secret bağımlılığını sıfırlar, paralel çalışmaları güvenli kılar ve ücretsizdir. Job-level serileştirme concurrency bloğu bu nedenle kaldırıldı.
2. **Defense-in-depth synthetic DB guard'ı:** Yalnızca CI YAML'ında sabit URL kullanmak yeterli görülmedi; migration komutlarının önüne loopback + `_test` adı zorlayan bir script konuldu. Böylece yanlış env değişkeni veya ileride eklenecek bir adım production/uzak DB'ye migrate edemez. Aynı guard integration global setup'ta da kullanılarak testlerin yanlışlıkla uzak bir DB'ye bağlanması engellendi.
3. **Global setup + JSON sonuç doğrulaması:** Mevcut integration dosyaları ortam yokken `describe.skip` ile yeşil görünebiliyordu. Global setup eksik yapılandırmada süreci hemen durdurur; JSON doğrulaması ise test seviyesinde skip/ pending/ todo veya eksik dosya kalmadığını kanıtlar. Böylece "başarılı görünen ama hiç test çalıştırmayan" CI durumu imkânsız hale geldi.
4. **Lokal Docker ortamı:** Tek komutla (`npm run test:integration:local`) tekrar üretilebilir, loopback'e sınırlı, `tmpfs` sayesinde artık veri bırakmayan, sonunda kendini temizleyen bir ortam sağlar. Varsayılan host portu 55432 seçilerek geliştiricinin lokal 5432 PostgreSQL'i ile çakışma riski azaltıldı. `compose.yaml` CI service container'ı ile aynı imaj ve DB adını kullanır.
5. **Bağımlılık stratejisi:** Tüm doğrudan paketler major atlamadan (Next 16.2 → 16.5, Prisma 7.8 → 7.10, better-auth 1.6 → 1.7, Vitest 4.1.10 → 4.1.12, Zod 4.4 → 4.6, shadcn 4.13 → 4.24) yükseltildi. `effect` için audit'in önerdiği `prisma@6` major downgrade'i yerine `overrides.effect = 3.22.6` kullanıldı; Prisma generate/validate/migrate ve tüm testler bu override ile doğrulandı. `postcss` override'ı 8.5.35'e çekildi. Eski `@hono/node-server` override'ı yeni ağaçta gereksiz kaldığı için kaldırıldı.
6. **Lockfile'ın yeniden üretilmesi:** `better-auth@1.7.31` ile `@better-auth/prisma-adapter@1.7.31` yükseltmesinde npm, eski lockfile'daki `@better-auth/core@1.6.23` peer kaydı nedeniyle `ERESOLVE` verdi. `--force`/`--legacy-peer-deps` ile peer kurallarını esnetmek yerine lockfile temiz şekilde yeniden üretildi; tüm semver aralıkları korundu ve `npm ci` ile birebir kurulum doğrulandı. Bu, ilgili transitif paketlerin de güvenli patch sürümlerine gelmesini sağladı.
7. **`engines.node` hizalaması:** Prisma 7.10.1'in gerçek runtime gereksinimi (`^20.19 || ^22.12 || >=24.0`) ile proje beyanı arasındaki uyumsuzluk giderildi; desteklenmeyen Node sürümlerinde kurulum/çalıştırma kazaları önlendi.
8. **Vitest config `.mts` dönüşümü:** Vitest 4.1.12'nin getirdiği Vite 8.4, `.ts` config dosyasını CommonJS olarak yüklemeye çalışıp gelecekte kırılacak bir uyarı veriyordu. Config'leri `.mts` yapmak uyarıyı kaldırdı ve davranışı değiştirmedi.
9. **CI audit kapısı:** `npm audit --audit-level=high` eklenerek güvenlik regresyonları CI'da erken yakalanır; mevcut ağaçta 0 bulgu olduğu için gate gürültü yaratmaz.

---

## 7. Kalan riskler ve yapılmayanlar

1. **Uzak GitHub Actions doğrulaması yapılmadı:** Değişiklikler talimat gereği commit/push edilmedi; CI workflow'u gerçek GitHub runner'ında henüz çalışmadı. Workflow adımları ve komutlar lokal olarak aynı sırayla simüle edilip doğrulandı, ancak ilk push sonrası GitHub Actions çalıştırması izlenmelidir.
2. **Docker imaj etiketi sabit değil:** `postgres:16-alpine` mutable bir tag'dir. Tekrar üretilebilirlik ve tedarik zinciri için ileride digest pinning veya kurumsal mirror düşünülebilir; CI ortamı Docker Hub'a erişebilmelidir.
3. **`effect` override'ı:** `@prisma/config@7.10.1` `effect@3.20.0` pinliyor; biz `3.22.6` override ediyoruz. Tüm Prisma komutları ve testler geçti, ancak Prisma ileride `effect` API'sindeki bir değişikliğe bağımlı hale gelirse override gözden geçirilmelidir. Prisma güncellemelerinde `effect` ve `postcss` override'ları gereklilik açısından tekrar kontrol edilmelidir.
4. **Lockfile'ta geniş transitif hareket:** Lockfile yeniden üretildiği için `@hookform/resolvers 5.4.0 → 5.9.2`, `vite 8.1.4 → 8.4.4`, `sharp 0.34.5 → 0.35.6` dahil birçok transitif sürüm yükseldi. Tüm unit/integration/build/lint/typecheck/format kapıları geçti; yine de PR incelemesinde lockfile diff'i gözden geçirilmelidir.
5. **Önceki denetimlerdeki P0/P1 açıkları kapsam dışı:** Email doğrulama/parola sıfırlama, yasal metin sayfaları, authenticated browser E2E, production outbox operasyon ekranı, cron zamanlaması ve gerçek production smoke doğrulaması bu Phase 1 kapsamında ele alınmadı; `docs/final-release-readiness-audit.md` içindeki açık riskler hâlâ geçerlidir.
6. **`@types/node` sürümü:** `devDependencies` içinde `@types/node` `^20` kalmıştır; runtime `engines` 20.19+/22.12+/24+ destekliyor. Yerel Node 24 ortamında tip kontrolü geçti; ileride Node 22/24 tipleriyle hizalanması değerlendirilebilir.
7. **Integration test dosyalarının içindeki eski skip dalı:** Global setup ve CI sonuç doğrulaması sessiz atlamayı engelliyor; ancak 16 test dosyasında hâlâ `databaseDescribe = enabled ? describe.sequential : describe.skip` kalıbı duruyor. Normal `npm run test:integration` akışında bu dal reachable değildir; ileride bu koşullu skip kalıbı tamamen kaldırılıp zorunlu hale getirilmesi teknik borç olarak not edilmiştir.

---

## 8. Phase 1 kabul kriterleri kontrol listesi

- [x] Main üzerinde değişiklik yapılmadı; izole dalda çalışıldı.
- [x] Production DB / gerçek kullanıcı verisi / production secret erişimi yok.
- [x] Ücretli servis kullanılmadı.
- [x] Harici test DB bağımlılığı kaldırıldı; GitHub Actions içinde health check'li geçici PostgreSQL service container'ı eklendi.
- [x] Yalnızca sentetik test veritabanında migration çalıştırılması guard + workflow ile zorunlu kılındı.
- [x] Workflow contract testleri yeni güvenlik modeline güncellendi (tümü geçti).
- [x] Integration testlerinin sessizce atlanması engellendi (global setup + JSON sonuç doğrulaması; negatif test exit 1).
- [x] Lokal Docker test ortamı tekrar üretilebilir hale getirildi (`compose.yaml` + `npm run test:integration:local`).
- [x] `npm audit` 0 açık (production ve development, doğrudan ve transitif).
- [x] `npm audit fix --force` kullanılmadı; her güncellemeden sonra regresyon testleri çalıştırıldı.
- [x] Node.js sürüm gereksinimi Prisma 7.10.1 uyumluluğuyla eşleştirildi.
- [x] Prisma generate/validate, temiz DB migration, unit testler, 16 integration dosyası, ESLint, TypeScript, Prettier, production build doğrulandı.
- [ ] Bu raporun dışında ayrı bir bağımsız güvenlik/pentest incelemesi yapılmadı (kapsam dışı).
- [ ] GitHub Actions üzerinde uzak CI çalıştırması doğrulanmadı (push yetkisi/onayı gerektirir).

---

## 9. Phase 1.1 — Bağımsız İnceleme ve Sertleştirme

**Tarih:** 20 Aralık 2026  
**Kapsam:** Lokal integration test harness'ının güvenli Docker temizliği, çalıştırma başına izolasyon, production ortam değişkeni sızıntısının engellenmesi, JSON sonuç doğrulamasının sertleştirilmesi ve negatif regresyon testleri. Uygulama özellikleri, görsel tasarım, CI workflow'u ve production ortamı değiştirilmedi; commit/push/merge yapılmadı.

### 9.1 Kapatılan bulgular ve yapılan değişiklikler

| Bulgu / gereksinim                                                                                                                                                   | Yapılan değişiklik                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Dosya(lar)                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `process.exit()` çağrıları `finally` bloğunu atlıyordu; migration/test/assertion hatasında Docker kaynakları sızabiliyordu                                           | Runner artık exit code döndürüyor; hiçbir yerde `process.exit()` yok. `finally` her durumda çalışıyor; migration, integration testi, sonuç doğrulaması ve `docker compose up` hatalarında yalnızca bu çalıştırmaya ait proje `down --volumes --remove-orphans` ile temizleniyor. `--keep` yalnızca başarılı çalıştırmada uygulanıyor; hata durumunda container yine kaldırılıyor. Temizlik hatası orijinal hatayı maskelemiyor.                                                                                                                                                                                                                                                                                                                                                                                                                  | `scripts/run-local-integration-tests.ts`                                                                                                                                              |
| Sabit Compose proje adı (`careerbridge-test-db`) ve sabit port (`55432`) paralel/çakışan çalıştırmalarda başka container ve veritabanlarına müdahale riski taşıyordu | Her çalıştırma `careerbridge-it-<pid>-<zaman>-<rastgele>` biçiminde benzersiz proje adı kullanıyor. `CAREERBRIDGE_TEST_DB_PORT` verilmemişse boş loopback portu otomatik seçiliyor; verilmişse Docker'a dokunmadan önce portun boş olduğu kontrol ediliyor ve doluysa net bir hatayla exit 1 veriliyor. Başka container, network, volume veya veritabanına dokunulmuyor.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `scripts/run-local-integration-tests.ts`, `compose.yaml` (değişmedi)                                                                                                                  |
| Test child süreçleri production `DATABASE_URL`, `DIRECT_URL`, auth, email ve deployment değişkenlerini miras alabiliyordu                                            | Yeni allowlist tabanlı ortam izolasyonu yalnızca gerekli sistem/tool değişkenlerini (`PATH`, `HOME`, Windows sistem değişkenleri, Docker bağlantı ayarları, `npm_execpath` vb.) aktarıyor. Vitest child'ı yalnızca sentetik `TEST_DATABASE_URL`, `APP_BASE_URL`, `BETTER_AUTH_*`, `EMAIL_*`, `DOCUMENT_STORAGE_*` ve `ADMIN_BOOTSTRAP_ENABLED=false` değerlerini alıyor; `DATABASE_URL` hiç verilmiyor. Migration child'ı yalnızca sentetik `DIRECT_URL` alıyor. `prisma generate`/migrate ve test worker'ları `DOTENV_CONFIG_PATH` ile boş fixture'a yönlendiriliyor; Docker Compose komutları da `--env-file tests/support/empty-dotenv.fixture` ile çalıştırılarak geliştirici `.env` dosyasının Compose değişkenlerini etkilemesi engelleniyor. Ayrıca integration `setupFiles` worker ortamını temizleyip sentetik değerlerle değiştiriyor. | `scripts/integration-environment.ts` (yeni), `tests/support/integration-sanitize-environment.ts` (yeni), `tests/support/empty-dotenv.fixture` (yeni), `vitest.integration.config.mts` |
| `assert-integration-results.mjs` yalnızca temel kontrolleri yapıyor; bozuk/eksik/tutarsız JSON raporlarını kaçırabiliyordu                                           | Validator artık JSON nesne yapısını, zorunlu sayısal alanları, `success` bayrağını, suite/test sayımlarının birbirini tutmasını, sıfır test durumunu, failed/pending/skipped/todo durumlarını, dosya durumlarını, assertion `fullName`/`status` alanlarını, eksik/çift/beklenmeyen dosyaları ve assertion sonuçlarıyla üst seviye sayımların tutarlılığını kontrol ediyor. Okunamayan veya geçersiz JSON dosyaları `::error::` mesajı ve exit 1 ile raporlanıyor.                                                                                                                                                                                                                                                                                                                                                                                | `scripts/assert-integration-results.mjs`                                                                                                                                              |
| Yeni negatif regresyon testleri gerekiyordu                                                                                                                          | 26 yeni unit test eklendi: ortam allowlist/denylist davranışı, sentetik environment üretimi, in-process sanitizasyon, benzersiz proje adı, port doğrulama/çakışma tespiti, migration/test/assertion/up hatalarında temizlik, `--keep` davranışı, validator'ın bozuk/eksik/tutarsız/skipped raporları reddi ve CLI'ın geçersiz JSON/eksik argüman davranışı.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `tests/operations/integration-tooling.test.ts` (yeni)                                                                                                                                 |
| Dokümantasyon yeni davranışı yansıtmalıydı                                                                                                                           | README, mimari dokümanı ve `.env.example` güncellendi; bu rapora Phase 1.1 bölümü eklendi.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `README.md`, `docs/architecture.md`, `.env.example`, bu rapor                                                                                                                         |

### 9.2 Doğrulama sonuçları (final)

| Komut / doğrulama                                                                           | Çıkış kodu | Gerçek sonuç                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------- | ---------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                  |          0 | **52 test dosyası, 472 test geçti** (Phase 1: 51 / 446; +1 dosya, +26 test)                                                                                                                                                                                                                                                                                                                                                                                                 |
| `npm run test:integration:local`                                                            |          0 | **16 test dosyası, 179 test geçti, 0 skipped**; otomatik seçilen `127.0.0.1:60403` portu ve benzersiz `careerbridge-it-21140-mxvvemqi-88b5dd6d` projesiyle çalıştı; 15 migration temiz disposable PostgreSQL 16'ya uygulandı; `assert-integration-results.mjs` raporu doğruladı (`16 files, 179 passed tests, 0 skipped`); `docker compose down --volumes --remove-orphans` çalıştırıldı ve sonrasında kalan `careerbridge-it` container/network/volume olmadığı doğrulandı |
| Docker kaynak kontrolü (`docker ps -a`, `docker network ls`, `docker volume ls` filtreleri) |          0 | `careerbridge-it` etiketli/adlı kalan container, network veya volume yok                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:integration` (opt-in olmadan)                                                 |          1 | Beklenen başarısızlık: global setup `RUN_DATABASE_INTEGRATION_TESTS=true` istiyor                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run lint`                                                                              |          0 | Temiz                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run typecheck`                                                                         |          0 | Temiz (`next typegen` + `tsc --noEmit`)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run format:check`                                                                      |          0 | `All matched files use Prettier code style!`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run build`                                                                             |          0 | Production build başarılı (Next.js 16.5.3, 141/141 static page)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm audit --audit-level=high`                                                              |          0 | `found 0 vulnerabilities`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `npm audit --omit=dev`                                                                      |          0 | `found 0 vulnerabilities`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `npx prisma validate`                                                                       |          0 | `The schema at prisma\schema.prisma is valid`                                                                                                                                                                                                                                                                                                                                                                                                                               |

**Not:** Phase 1.1'de bağımlılık veya lockfile değişikliği yapılmadı. İlk lokal integration denemesi Docker Desktop daemon'ı kapalı olduğu için `up` aşamasında exit 1 verdi; runner bu durumda da kendi benzersiz projesi için temizlik komutunu denedi ve hata mesajlarını bastı. Docker Desktop başlatıldıktan sonra yukarıdaki başarılı çalıştırma tekrarlandı.

### 9.3 Phase 1.1 kalan riskler / notlar

1. **Dinamik port seçiminde küçük TOCTOU penceresi:** Port `127.0.0.1:0` üzerinde bulunup kapatıldıktan sonra Docker'a bağlanır. Arada başka bir süreç portu kaparsa `docker compose up` başarısız olur; runner yalnızca kendi benzersiz projesini temizler ve exit 1 verir. Başka container/veritabanına müdahale edilmez; istenirse ileride otomatik port yeniden denemesi eklenebilir.
2. **Docker daemon bağımlılığı:** Lokal integration testleri için Docker Desktop/daemon çalışıyor olmalıdır. Daemon kapalıysa `up` ve temizlik komutları başarısız olur; oluşturulmuş bir kaynak olmadığı için sızıntı oluşmaz. CI'da GitHub Actions service container kullanıldığından bu bağımlılık yoktur.
3. **Sistem ortamı allowlist'i:** Standart Node/npm/Docker ve Windows/Linux sistem değişkenleri kapsanıyor; kurumsal proxy veya özel araç zinciri ek değişkenler gerektirirse `scripts/integration-environment.ts` allowlist'i bilinçli olarak genişletilmelidir. Bu değişkenlerin production secret'ı olarak eklenmemesi gerekir.
4. **Docker imaj etiketi:** `postgres:16-alpine` mutable tag'i Phase 1'deki gibi sabit değil; digest pinning/ileride kurumsal mirror değerlendirilebilir.
5. **Uzak CI ve eski skip dalları:** Değişiklikler commit/push edilmediği için GitHub Actions uzak çalıştırması hâlâ doğrulanmadı; 16 integration dosyasındaki eski `describe.skip` dalları da teknik borç olarak duruyor (global setup ve JSON validator sessiz atlamayı engelliyor).
6. **`--keep` davranışı:** Başarılı çalıştırmada `--keep` container'ı ayakta bırakır ve durdurma komutunu benzersiz proje adıyla yazdırır; başarısız çalıştırmada kaynak sızıntısını önlemek için `--keep` verilmiş olsa bile container temizlenir.

### 9.4 Phase 1.1 kabul kriterleri kontrol listesi

- [x] `scripts/run-local-integration-tests.ts` içinde `process.exit()` kaldırıldı; `finally` her hatada çalışıyor.
- [x] Migration, integration testi, assertion ve `docker compose up` hatalarında Docker kaynakları temizleniyor.
- [x] Her çalıştırmada benzersiz Compose proje adı kullanılıyor.
- [x] Port çakışmasında başka container/veritabanına müdahale edilmiyor; net hata ve exit 1 veriliyor.
- [x] Child süreçlere production `DATABASE_URL`, `DIRECT_URL`, auth, email veya deployment değişkenleri aktarılmıyor; yalnızca sentetik yapılandırma kullanılıyor.
- [x] `assert-integration-results.mjs` eksik, bozuk ve tutarsız raporlarda başarısız oluyor.
- [x] Yeni negatif regresyon testleri eklendi (26 test) ve tüm unit testler geçti.
- [x] Unit, integration, lint, typecheck, format, build, Prisma validate ve npm audit kontrolleri yeniden çalıştırıldı; sonuçlar gerçek çıktılarla raporlandı.
- [x] `docs/audits/phase-1-foundation-report.md` Phase 1.1 değişiklikleri, doğrulama sonuçları ve kalan risklerle güncellendi.
- [x] Phase 2'ye geçilmedi (talimat gereği bu görev burada durduruldu).
