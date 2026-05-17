# Sohbet — Gerçek Zamanlı Mesajlaşma Platformu

WhatsApp/BiP tarzı, gerçek çalışan mesajlaşma uygulaması.

## Özellikler

- Gerçek zamanlı mesajlaşma (Socket.io)
- Kayıt / giriş sistemi (JWT)
- Bireysel ve grup sohbetleri
- Yazıyor... göstergesi
- Okundu / iletildi işaretleri
- Mesaj yanıtlama (alıntı)
- Mesaj silme
- Dosya & resim gönderme
- Online / offline durumu
- Durum güncelleme
- Kullanıcı arama
- Sohbet susturma
- Sayfalı mesaj yükleme (scroll ile yükle)
- Mobil uyumlu tasarım
- SQLite veritabanı (kurulum gerektirmez)

## Kurulum

### Gereksinimler
- Node.js 18+
- npm

### Adımlar

```bash
# 1. Projeyi aç
cd sohbet

# 2. Bağımlılıkları yükle
npm install

# 3. Uygulamayı başlat
npm start

# Geliştirme modunda başlatmak için (otomatik yeniden başlatma):
npm run dev
```

### Tarayıcıda aç
```
http://localhost:3000
```

## Kullanım

1. "Kayıt Ol" sekmesinden hesap oluştur
2. Farklı tarayıcı/sekme açarak ikinci hesap oluştur
3. Kullanıcı adıyla arama yap → sohbet başlat
4. Mesajlaş!

## Yapı

```
sohbet/
├── server/
│   ├── index.js          # Express + Socket.io sunucusu
│   ├── db.js             # SQLite veritabanı
│   ├── middleware/
│   │   └── auth.js       # JWT middleware
│   └── routes/
│       ├── auth.js       # Kayıt, giriş, profil
│       ├── chats.js      # Sohbet yönetimi
│       ├── messages.js   # Mesaj CRUD
│       └── upload.js     # Dosya yükleme
├── public/
│   ├── index.html        # Ana sayfa
│   ├── css/
│   │   └── style.css     # Tüm stiller
│   └── js/
│       └── app.js        # Frontend mantığı
├── data/                 # SQLite DB (otomatik oluşur)
├── uploads/              # Yüklenen dosyalar (otomatik oluşur)
└── package.json
```

## Ortam Değişkenleri (isteğe bağlı)

```env
PORT=3000
JWT_SECRET=kendi_gizli_anahtarin
```

## Canlıya Almak (Deploy)

### Railway / Render / Fly.io
- Projeyi GitHub'a yükle
- Servis seç ve bağla
- `npm start` komutunu gir
- Otomatik deploy olur

### VPS (Ubuntu)
```bash
npm install -g pm2
pm2 start server/index.js --name sohbet
pm2 save
pm2 startup
```
