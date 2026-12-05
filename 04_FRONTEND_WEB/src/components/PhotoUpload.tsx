import { useRef, useState } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { Avatar } from "./ui";
import { api } from "../lib/api";

export function PhotoUpload({ name, src, endpoint, onDone, size = "lg" }: { name: string; src?: string | null; endpoint: string; onDone?: (photo: string) => void; size?: "lg" | "md" }) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const upload = async (file?: File) => {
    if (!file) return;
    if (!file.type.match(/^image\/(jpeg|png|webp)$/)) { setError("Chỉ nhận ảnh JPEG, PNG, WebP"); return; }
    setWorking(true); setError("");
    try {
      const image = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 320 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const data_uri = canvas.toDataURL("image/jpeg", .76);
      await api(endpoint, { method: "PUT", body: { data_uri } });
      onDone?.(data_uri);
    } catch (e) { setError((e as Error).message); }
    finally { setWorking(false); if (input.current) input.current.value = ""; }
  };
  return <div className="inline-flex flex-col items-center gap-2">
    <button type="button" disabled={working} onClick={() => input.current?.click()} className="group relative rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand" title="Thay ảnh đại diện">
      <Avatar name={name} src={src} size={size === "lg" ? "xl" : "lg"} />
      <span className="absolute bottom-0 right-0 grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-brand text-white shadow-md group-hover:bg-blue-800">{working ? <LoaderCircle size={15} className="animate-spin"/> : <Camera size={15}/>}</span>
    </button>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => upload(e.target.files?.[0])}/>
    <span className="text-[11px] text-slate-500">Nhấn biểu tượng máy ảnh để cập nhật</span>
    {error && <p role="alert" className="max-w-56 text-center text-xs text-red-600">{error}</p>}
  </div>;
}
