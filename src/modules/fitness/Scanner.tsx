import { useEffect, useRef, useState } from "react";

type Detector = { detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

// Live camera barcode reader. Native BarcodeDetector where the browser has it (Chrome, Android);
// iOS Safari has none, so the ZXing ponyfill is loaded on demand.
// ponytail: the ponyfill fetches its wasm from jsDelivr; self-host it if the app must scan offline.
export default function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
	const video = useRef<HTMLVideoElement>(null);
	const [error, setError] = useState("");

	useEffect(() => {
		let stopped = false;
		let stream: MediaStream | undefined;
		(async () => {
			const native = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
			const Ctor = native ?? ((await import("barcode-detector/ponyfill")).BarcodeDetector as unknown as DetectorCtor);
			const detector = new Ctor({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
			stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
			if (stopped || !video.current) return stream.getTracks().forEach((t) => t.stop());
			video.current.srcObject = stream;
			await video.current.play();
			while (!stopped) {
				const [hit] = await detector.detect(video.current).catch(() => []);
				if (hit?.rawValue) return onCode(hit.rawValue);
				await new Promise((r) => setTimeout(r, 200));
			}
		})().catch((e: Error) => setError(e.name === "NotAllowedError" ? "Camera access was denied. Type the barcode instead." : e.name === "NotFoundError" ? "No camera found. Type the barcode instead." : e.message));
		return () => {
			stopped = true;
			stream?.getTracks().forEach((t) => t.stop());
		};
	}, [onCode]);

	return (
		<div className="scanner">
			{error ? <p className="muted">{error}</p> : <video ref={video} playsInline muted />}
			<button type="button" className="link" onClick={onClose}>Close camera</button>
		</div>
	);
}
