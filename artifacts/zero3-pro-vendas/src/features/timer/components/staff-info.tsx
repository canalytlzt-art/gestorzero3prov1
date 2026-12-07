import { useState } from 'react';
import { ExternalLink, ImagePlus, Link2, Lock, Trash2 } from 'lucide-react';
import { MAX_STAFF_IMAGE_CHARS, MAX_STAFF_IMAGES, type StaffInfo } from '@workspace/timer-engine';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const EMPTY: StaffInfo = { text: '', links: [], images: [] };
const isHttp = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());
export const hasStaffInfo = (info: StaffInfo | undefined | null) => !!info && (!!info.text.trim() || info.links.length > 0 || info.images.length > 0);

/**
 * Comprime um print no navegador (JPEG, lado maior ≤ 1280 px) até caber no limite por imagem.
 * Nada é enviado para serviços externos: a imagem fica dentro do treino, privada da equipe.
 */
export async function compressImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use uma imagem PNG, JPG ou WebP.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      el.src = url;
    });
    for (const [side, quality] of [[1280, 0.75], [1024, 0.68], [800, 0.6], [640, 0.55]] as const) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Navegador sem suporte a imagens.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_STAFF_IMAGE_CHARS) return data;
    }
    throw new Error('Imagem grande demais mesmo após compressão. Recorte o print ou use um link.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Editor das "Informações ao profissional": texto, links (inclusive vídeo) e prints. Nunca vão para a TV. */
export function StaffInfoEditor({ value, onChange, title = 'Informações ao profissional', testId = 'staff-info-editor' }: { value: StaffInfo | undefined; onChange: (v: StaffInfo) => void; title?: string; testId?: string }) {
  const info = value ?? EMPTY;
  const [link, setLink] = useState({ label: '', url: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const addImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    setBusy(true);
    try {
      const room = MAX_STAFF_IMAGES - info.images.length;
      const picked = [...files].slice(0, Math.max(0, room));
      const images = [...info.images];
      for (const f of picked) images.push({ id: crypto.randomUUID(), name: f.name.slice(0, 120), dataUrl: await compressImage(f) });
      onChange({ ...info, images });
      if (files.length > room) setError(`Limite de ${MAX_STAFF_IMAGES} imagens por etapa.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao anexar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset className="space-y-2 rounded-xl border border-dashed border-[var(--z3-select)]/50 bg-[var(--z3-select-soft)]/40 p-3" data-testid={testId}>
      <legend className="flex items-center gap-1.5 px-1 text-sm font-bold text-[var(--z3-select-ink)]"><Lock size={13} /> {title}</legend>
      <p className="text-xs text-[var(--z3-text-3)]">Privado da equipe: aparece no painel do coach, nunca na TV.</p>
      <textarea className="z3-input min-h-[72px]" value={info.text} maxLength={4000} placeholder="Ex.: foco na pegada do Clean; adaptar para gestantes…" onChange={(e) => onChange({ ...info, text: e.target.value })} aria-label="Instruções ao profissional" data-testid="input-staff-text" />
      {info.links.length ? (
        <ul className="space-y-1 text-sm">
          {info.links.map((l, i) => (
            <li key={`${l.url}-${i}`} className="flex items-center gap-2">
              <Link2 size={13} className="shrink-0 text-[var(--z3-text-3)]" />
              <span className="min-w-0 flex-1 truncate">{l.label || l.url}</span>
              <button type="button" className="z3-btn z3-btn-ghost !min-h-8 !px-2" aria-label="Remover link" onClick={() => onChange({ ...info, links: info.links.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
      ) : null}
      {info.links.length < 10 ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_1.6fr_auto]">
          <input className="z3-input" placeholder="Rótulo (ex.: vídeo do movimento)" value={link.label} maxLength={120} onChange={(e) => setLink({ ...link, label: e.target.value })} aria-label="Rótulo do link" />
          <input className="z3-input" placeholder="https://…" value={link.url} maxLength={600} onChange={(e) => setLink({ ...link, url: e.target.value })} aria-label="Endereço do link" data-testid="input-staff-link" />
          <button type="button" className="z3-btn z3-btn-ghost" disabled={!isHttp(link.url)} onClick={() => { onChange({ ...info, links: [...info.links, { label: link.label.trim(), url: link.url.trim() }] }); setLink({ label: '', url: '' }); }} data-testid="button-add-staff-link"><Link2 size={14} /> Adicionar link</button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {info.images.map((img) => (
          <span key={img.id} className="relative">
            <img src={img.dataUrl} alt={img.name || 'Anexo'} className="h-16 w-16 rounded-lg border border-[var(--z3-border)] object-cover" />
            <button type="button" className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-[var(--z3-graphite)] text-white" aria-label="Remover imagem" onClick={() => onChange({ ...info, images: info.images.filter((x) => x.id !== img.id) })}><Trash2 size={11} /></button>
          </span>
        ))}
        {info.images.length < MAX_STAFF_IMAGES ? (
          <label className={`z3-btn z3-btn-ghost cursor-pointer ${busy ? 'opacity-60' : ''}`}>
            <ImagePlus size={14} /> {busy ? 'Comprimindo…' : 'Anexar imagem/print'}
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" disabled={busy} onChange={(e) => { void addImages(e.target.files); e.target.value = ''; }} data-testid="input-staff-image" />
          </label>
        ) : null}
      </div>
      {error ? <p className="text-xs font-semibold text-red-700">{error}</p> : null}
    </fieldset>
  );
}

/** Leitura no painel do coach (texto, links e prints ampliáveis). */
export function StaffInfoView({ info, title = 'Informações ao profissional', compact }: { info: StaffInfo | undefined | null; title?: string; compact?: boolean }) {
  const [zoom, setZoom] = useState<string | null>(null);
  if (!hasStaffInfo(info)) return null;
  const data = info!;
  return (
    <div className={`rounded-xl border border-[var(--z3-select)]/40 bg-[var(--z3-select-soft)]/50 ${compact ? 'p-2' : 'p-3'}`} data-testid="staff-info-view">
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--z3-select-ink)]"><Lock size={12} /> {title}</p>
      {data.text.trim() ? <p className="mt-1 whitespace-pre-wrap text-sm">{data.text}</p> : null}
      {data.links.length ? (
        <ul className="mt-1 space-y-0.5 text-sm">
          {data.links.map((l, i) => (
            <li key={`${l.url}-${i}`}><a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--z3-select-ink)] underline"><ExternalLink size={12} /> {l.label || l.url}</a></li>
          ))}
        </ul>
      ) : null}
      {data.images.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {data.images.map((img) => (
            <button key={img.id} type="button" onClick={() => setZoom(img.dataUrl)} aria-label={`Ampliar ${img.name || 'imagem'}`}>
              <img src={img.dataUrl} alt={img.name || 'Anexo'} className="h-20 w-20 rounded-lg border border-[var(--z3-border)] object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      <Dialog open={!!zoom} onOpenChange={(o) => !o && setZoom(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Anexo</DialogTitle>
            <DialogDescription>Privado da equipe — não aparece na TV.</DialogDescription>
          </DialogHeader>
          {zoom ? <img src={zoom} alt="Anexo ampliado" className="max-h-[75dvh] w-full object-contain" /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
