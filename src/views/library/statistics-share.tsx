import { useEffect, useRef, useState } from "react";
import { Download, Share2, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { summarize } from "./statistics";

type Summary = {
  auto: boolean;
  stats: ReturnType<typeof summarize>;
  range: string;
  source: string;
  duration: (minutes: number) => string;
  peak: string;
  partial: boolean;
  period: number;
  choose: (i: number) => void;
  labels: string[];
};
const button =
  "inline-flex items-center gap-2 rounded-full bg-elevated px-4 py-2 text-sm font-semibold text-ink ring-1 ring-edge-soft hover:bg-raised";

async function loadArtwork(work: Summary["stats"]["works"][number]) {
  const urls = [];
  if (work.imdb)
    urls.push(
      "https://images.metahub.space/background/medium/" + encodeURIComponent(work.imdb) + "/img",
    );
  if (work.poster)
    urls.push("https://simkl.in/posters/" + encodeURIComponent(work.poster) + "_m.jpg");
  if (work.imdb)
    urls.push(
      "https://images.metahub.space/poster/medium/" + encodeURIComponent(work.imdb) + "/img",
    );
  for (const url of urls) {
    try {
      const response = await fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(3500),
      });
      if (response.ok) return await createImageBitmap(await response.blob());
    } catch {
      /* Try the other artwork if a CDN is unavailable or disallows canvas exports. */
    }
  }
  return null;
}

export function ShareSummary({
  auto,
  stats,
  range,
  source,
  duration,
  peak,
  partial,
  period,
  choose,
  labels,
}: Summary) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState("");
  const [error, setError] = useState(false);
  const [file, setFile] = useState<File>();
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image);
    },
    [image],
  );
  const [drawing, setDrawing] = useState(false);
  const busy = useRef(false);
  const [failed, setFailed] = useState(false);
  async function create() {
    if (busy.current || !stats.works.length) return;
    busy.current = true;
    setFailed(false);
    setDrawing(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1350;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      const ctx = context;
      const root = getComputedStyle(document.documentElement);
      const color = (name: string) => root.getPropertyValue("--color-" + name).trim();
      const ink = color("ink"),
        accent = color("accent"),
        muted = color("ink-muted");
      const rtl = document.documentElement.dir === "rtl";
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.textAlign = "center";
      function text(label: string, x: number, y: number, size: number, fill = ink, width = 900) {
        ctx.fillStyle = fill;
        ctx.font = "bold " + size + "px " + root.fontFamily;
        ctx.fillText(label, x, y, width);
      }
      function tile(x: number, y: number, w: number, h: number) {
        ctx.fillStyle = color("elevated");
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 36);
        ctx.fill();
      }
      ctx.fillStyle = color("canvas");
      ctx.fillRect(0, 0, 1080, 1350);
      ctx.direction = "ltr";
      text("H A R B O R    /    " + source, 540, 95, 31, accent);
      ctx.direction = rtl ? "rtl" : "ltr";
      text(t("Stats") + " · " + labels[period], 540, 200, 58);
      ctx.direction = "ltr";
      text(range, 540, 266, 32, muted);
      ctx.direction = rtl ? "rtl" : "ltr";
      tile(64, 303, 952, 195);
      text(t("stats.estimated"), 540, 365, 36, muted);
      text(duration(stats.minutes), 540, 456, 76, accent, 840);
      const counts = [
        [t("Movies"), stats.works.filter((w) => w.type === "movie").length],
        [t("Series"), stats.works.filter((w) => w.type === "series").length],
        [t("Episodes"), stats.episodes],
      ] as const;
      counts.forEach(([label, n], i) => {
        const x = 64 + (rtl ? 2 - i : i) * 323;
        tile(x, 522, 306, 155);
        text(label, x + 153, 581, 30, muted, 270);
        text(String(n), x + 153, 650, 55);
      });
      const top = [...stats.works].sort((a, b) => b.minutes - a.minutes || b.count - a.count)[0];
      tile(64, 705, 952, 475);
      text(t("stats.top"), 540, 765, 34, accent);
      const art = await loadArtwork(top);
      if (art) {
        ctx.save();
        const scale =
          art.width > art.height ? Math.max(904 / art.width, 255 / art.height) : 255 / art.height;
        const w = art.width * scale,
          h = art.height * scale;
        const frame = Math.min(w, 904);
        ctx.beginPath();
        ctx.roundRect(540 - frame / 2, 794, frame, 255, 24);
        ctx.clip();
        ctx.drawImage(art, 540 - w / 2, 794 - (h - 255) * 0.32, w, h);
        ctx.restore();
        art.close();
        text(top.name, 540, 1100, 41, ink, 860);
      } else text(top.name, 540, 962, 60, ink, 860);
      text(
        duration(top.minutes) +
          (top.type === "series" ? "  ·  " + t("Episodes") + " " + top.count : ""),
        540,
        1150,
        34,
        muted,
      );
      text(peak, 540, 1250, 36);
      text(
        [
          partial ? t("stats.partial") : "",
          stats.missing ? t("stats.missing") + " " + stats.missing : "",
        ]
          .filter(Boolean)
          .join(" · "),
        540,
        1310,
        28,
        muted,
      );
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("PNG unavailable");
      if (!ref.current) return;
      const png = new File([blob], "Harbor-" + source + "-" + period + ".png", {
        type: "image/png",
      });
      setFile(png);
      setImage(URL.createObjectURL(png));
      setError(false);
      ref.current?.showModal();
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setDrawing(false);
    }
  }
  const opened = useRef(false);
  useEffect(() => {
    if (auto && !opened.current) {
      opened.current = true;
      void create();
    }
  }, [auto]);
  const native = file && navigator.canShare?.({ files: [file] });
  return (
    <>
      <button
        type="button"
        className={button}
        disabled={drawing || !stats.works.length}
        onClick={() => void create()}
      >
        <Share2 size={16} />
        {drawing ? t("Loading") : t("Share")}
      </button>
      {failed && <span role="alert">{t("Failed to load")}</span>}
      <dialog
        ref={ref}
        className="m-auto max-h-[95vh] max-w-[94vw] rounded-3xl bg-canvas p-5 text-ink backdrop:bg-canvas/80"
        onClick={(e) => {
          if (e.target === ref.current) ref.current.close();
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-4">
          <select
            className="rounded-xl bg-raised p-2"
            aria-label={t("Share")}
            value={period}
            onChange={(e) => {
              ref.current?.close();
              choose(Number(e.target.value));
            }}
          >
            {labels.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          <button type="button" aria-label={t("Close")} onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        {image && (
          <img src={image} className="mx-auto max-h-[65vh] rounded-2xl" alt={t("Preview")} />
        )}
        <div className="mt-4 flex justify-center gap-3">
          <a href={image} download={file?.name} className={button}>
            <Download size={16} />
            PNG · {t("Download")}
          </a>
          {native && (
            <button
              type="button"
              className={button}
              onClick={() =>
                void navigator.share({ files: [file] }).catch((e) => {
                  if (e.name !== "AbortError") setError(true);
                })
              }
            >
              <Share2 size={16} />
              {t("Share")}
            </button>
          )}
        </div>
        {error && <p role="alert">{t("Failed to load")}</p>}
      </dialog>
    </>
  );
}
