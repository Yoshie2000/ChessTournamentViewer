import { Chessground } from "@lichess-org/chessground";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Api } from "@lichess-org/chessground/api";
import type { Config } from "@lichess-org/chessground/config";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { LiveEngineDataEntry } from "../../LiveInfo";
import { Chess960, type Square } from "../../chess.js/chess";
import "./Board.css";
import { useSettings } from "@/context/KibitzerSettings";

const BOARD_THROTTLE_MS = 50;

export type BoardHandle = {
  updateBoard: (
    game: Chess960,
    currentMoveNumber: number,
    liveInfos?: LiveEngineDataEntry,
    bypassRateLimit?: boolean
  ) => void;
};

export type BoardProps = { id?: string; animated: boolean };

export const Board = forwardRef<BoardHandle, BoardProps>((props, ref) => {
  const boardElementRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<Api>(null);
  const lastBoardUpdateRef = useRef(new Date().getTime());

  useEffect(() => {
    if (boardRef.current || !boardElementRef.current) return;
    boardRef.current = Chessground(boardElementRef.current, {
      orientation: "white",
      movable: { free: false, color: undefined, dests: undefined },
      selectable: { enabled: false },
      animation: { enabled: props.animated },
    });
  }, [props.animated]);

  useImperativeHandle(
    ref,
    () => ({
      updateBoard(game, currentMoveNumber, liveInfos, bypassRateLimit) {
        if (!boardRef.current) return;

        const currentTime = new Date().getTime();
        if (
          !bypassRateLimit &&
          currentTime - lastBoardUpdateRef.current <= BOARD_THROTTLE_MS
        )
          return;

        const fen = game.fenAt(currentMoveNumber);
        const lastMove = game.moveAt(currentMoveNumber);

        const arrows: DrawShape[] = [];
        const position = new Chess960(fen);
        const legalMoves = position.moves();

        const findNextMove = (pv: string[], pvSan: string[]) =>
          pv.find(
            (move, i) =>
              legalMoves.includes(pvSan[i]) &&
              // Make sure not just the SAN but also the side to move matches
              position.get(move.slice(0, 2) as Square)?.color ===
                position.turn()
          );

        let moveWhite: string | null = null;
        if (liveInfos?.white.liveInfo) {
          const pv = liveInfos.white.liveInfo.info.pv.split(" ");
          const pvSan = liveInfos.white.liveInfo.info.pvSan?.split(" ") ?? [];

          const nextMove = findNextMove(pv, pvSan);
          if (nextMove && nextMove.length >= 4) {
            moveWhite = nextMove;
            arrows.push({
              orig: (nextMove.slice(0, 2) as Square) || "a1",
              dest: (nextMove.slice(2, 4) as Square) || "a1",
              brush: liveInfos.white.liveInfo.info.color,
            });
          }
        }

        if (liveInfos?.black.liveInfo) {
          const pv = liveInfos.black.liveInfo.info.pv.split(" ");
          const pvSan = liveInfos.black.liveInfo.info.pvSan?.split(" ") ?? [];

          const nextMove = findNextMove(pv, pvSan);
          if (nextMove && nextMove === moveWhite) {
            arrows[0].brush = "agree";
          } else if (nextMove && nextMove.length >= 4) {
            arrows.push({
              orig: (nextMove.slice(0, 2) as Square) || "a1",
              dest: (nextMove.slice(2, 4) as Square) || "a1",
              brush: liveInfos.black.liveInfo.info.color,
            });
          }
        }

        for (const color of ["green", "red", "blue"] as const) {
          if (liveInfos?.[color].liveInfo) {
            const liveInfo = liveInfos[color].liveInfo.info;
            const pv = liveInfo.pv.split(" ");
            const pvSan = liveInfo?.pvSan?.split(" ") ?? [];

            const nextMove = findNextMove(pv, pvSan);
            if (nextMove && nextMove.length >= 4) {
              arrows.push({
                orig: (nextMove.slice(0, 2) as Square) || "a1",
                dest: (nextMove.slice(2, 4) as Square) || "a1",
                brush: color,
              });
            }
          }
        }

        const config: Config = {
          drawable: {
            // @ts-expect-error custom brush colors
            brushes: {
              white: { key: "white", color: "#fff", opacity: 1, lineWidth: 10 },
              black: { key: "black", color: "#000", opacity: 1, lineWidth: 10 },
              agree: {
                key: "agree",
                color: "#c548c5",
                opacity: 1,
                lineWidth: 10,
              },
              red: {
                key: "red",
                color: "#ff1f1f",
                opacity: 0.75,
                lineWidth: 4,
              },
              blue: {
                key: "blue",
                color: "#0D47A1",
                opacity: 0.75,
                lineWidth: 4,
              },
              green: {
                key: "green",
                color: "#17a01d",
                opacity: 0.75,
                lineWidth: 7,
              },
            },
            enabled: false,
            eraseOnMovablePieceClick: false,
            shapes: arrows,
          },
          fen,
          ...(lastMove
            ? { lastMove: [lastMove.from, lastMove.to] }
            : { lastMove: [] }),
        };

        requestAnimationFrame(() => {
          boardRef.current?.set(config);
          boardRef.current?.setAutoShapes(arrows);
        });
        lastBoardUpdateRef.current = new Date().getTime();
      },
    }),
    []
  );

  const noCoordinates = !useSettings().showCoordinates;
  return (
    <div
      ref={boardElementRef}
      className={`board ${noCoordinates ? "noCoordinates" : ""}`}
      {...props}
    />
  );
});
