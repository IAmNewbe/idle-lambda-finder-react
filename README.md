# Idle Lambda Finder (React + Vite)

Web app tanpa backend untuk mencari lambda/channel DWDM yang idle dari export
"Manage WDM Trail" (.xlsx). Data tersimpan di localStorage browser.

## Menjalankan (butuh Node.js 18+)

    npm install
    npm run dev       # development: http://localhost:5173
    npm run build     # hasil build di folder dist/ (situs statis)
    npm run preview   # cek hasil build secara lokal

Isi folder dist/ bisa diunggah ke Netlify, Vercel, Cloudflare Pages,
GitHub Pages, atau web server biasa.

## Struktur

- src/lib/lambda.js          parsing, channel plan, analisis, ekspor Excel
- src/hooks/useLocalStorage.js  hook penyimpanan localStorage
- src/App.jsx                tampilan
- src/styles.css             gaya (mendukung mode gelap)
