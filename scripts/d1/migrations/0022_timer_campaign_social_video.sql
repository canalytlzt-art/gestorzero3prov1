-- Campanhas na TV com vídeo do TikTok e Reels do Instagram, além do YouTube (28/12/2026).
-- Aditiva: a restrição CHECK de "kind" (image/youtube) não pode ser alterada sem recriar a tabela,
-- então um vídeo por link continua gravado com kind = 'youtube' e a plataforma real fica em
-- video_platform. Linhas antigas (video_platform NULL) continuam sendo YouTube como antes.
ALTER TABLE timer_tv_campaigns ADD COLUMN video_platform TEXT CHECK (video_platform IS NULL OR video_platform IN ('tiktok', 'instagram'));
ALTER TABLE timer_tv_campaigns ADD COLUMN video_id TEXT;
ALTER TABLE timer_tv_campaigns ADD COLUMN video_url TEXT;
