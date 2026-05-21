# 오늘의 비명 영수증 (SCREAM RECEIPT)

마이크에 대고 소리지르면 음량을 측정해 영수증 형태로 점수를 뽑아주는 사이트.

- 모든 처리는 브라우저 안에서 (Web Audio API). **녹음 없음, 서버 없음.**
- 음량(RMS)만 실시간으로 읽고, 측정이 끝나면 바로 사라집니다.

## 로컬 실행

```bash
npm install
npm run dev
```

## 빌드

```bash
npm run build
```

## 배포 (Vercel)

Vercel에서 이 레포를 import하면 자동으로 Vite 프로젝트로 인식합니다.
- Framework Preset: **Vite**
- Build Command: `npm run build`
- Output Directory: `dist`

> 마이크는 https 환경에서만 작동합니다. Vercel은 기본 https라 문제없습니다.
