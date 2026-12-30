import type { CCCEngine } from "../../types";
import { useEventStore } from "../../context/EventContext";
import "./EngineLogo.css";

type EngineLogoProps = { engine?: CCCEngine; size?: number };

function getImageUrl(
  engine: CCCEngine | undefined,
  provider: "ccc" | "tcec"
): string {
  if (provider === "tcec") {
    if (engine?.imageUrl.includes("https")) {
      return engine.imageUrl;
    }

    if (engine?.imageUrl) {
      const engineName = `${engine.imageUrl[0].toUpperCase()}${engine.imageUrl.slice(1).toLowerCase()}`;
      return `https://ctv.yoshie2000.de/tcec/image/engine/${engineName}.png`;
    }

    return "https://ctv.yoshie2000.de/tcec/image/tcec2.jpg";
  }

  let engineName = engine?.name.toLowerCase() ?? "heimdall";
  if (engineName.includes(" ")) {
    engineName = engineName.split(" ")[0];
  }

  return `https://images.chesscomfiles.com/chess-themes/computer_chess_championship/avatars/${engineName}.png`;
}

export function EngineLogo({ engine, size = 36 }: EngineLogoProps) {
  const activeProvider = useEventStore((state) => state.activeProvider);
  const src = getImageUrl(engine, activeProvider);

  return (
    <img
      src={src}
      style={{
        width: `${size * (activeProvider === "tcec" ? 1.75 : 1)}px`,
        margin: `${size / 6}px`,
        borderRadius: activeProvider === "tcec" ? "2px" : "4px",
        aspectRatio: activeProvider === "tcec" ? "1.75 / 1" : "1 / 1",
      }}
      className="engineLogo"
      onError={(event) => {
        // Safe fallback that will never change
        (event.target as HTMLImageElement).src =
          "https://images.chesscomfiles.com/chess-themes/computer_chess_championship/avatars/heimdall.png";
      }}
    />
  );
}
