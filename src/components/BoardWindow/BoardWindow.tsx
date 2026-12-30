import { memo, useCallback, useEffect, useRef } from "react";
import { useLiveBoard } from "../../hooks/BoardHook";
import { useEventStore } from "../../context/EventContext";
import { useLiveInfo } from "../../context/LiveInfoContext";
import { TCECWebSocket } from "../../TCECWebsocket";
import { CCCWebSocket, type SocketMessageFromClient } from "../../CCCWebsocket";
import type { CCCLiveInfo, CCCMessage } from "../../types";
import {
  EmptyEngineDefinition,
  extractLiveInfoFromGame,
  getTimeControl,
  type EngineColor,
} from "../../LiveInfo";
import { loadLiveInfos } from "../../LocalStorage";
import { type Square } from "../../chess.js/chess";
import { uciToSan } from "../../utils";
import { EngineMinimal } from "../EngineWindow/EngineMinimal";
import { GameResultOverlay } from "./GameResultOverlay";
import { useKibitzer } from "../../hooks/useKibitzer";
import { LiveMoveList } from "./LiveMoveList";
import { useMediaQuery } from "react-responsive";

const wsByProvider = {
  ccc: new CCCWebSocket(),
  tcec: new TCECWebSocket(),
} as const;

const searchParams = new URL(location.href).searchParams;

const _initialProvider =
  searchParams.get("provider") === "tcec" ? "tcec" : "ccc";
const _initialEvent = searchParams.get("event");
const _initialGame = searchParams.get("game");

export const BoardWindow = memo(() => {
  const activeWSRef = useRef(wsByProvider[_initialProvider]);

  const { Board, updateBoard } = useLiveBoard({
    animated: true,
    id: "main-board",
  });

  useKibitzer({ updateBoard });

  const activeProvider = useEventStore((state) => state.activeProvider);
  const activeEvent = useEventStore((state) => state.activeEvent);
  const game = useLiveInfo((state) => state.game);

  const initialEvent = useRef<string | null>(_initialEvent);
  const initialGame = useRef<string | null>(_initialGame);

  const handleLiveInfo = useCallback(
    (msg: CCCLiveInfo) => {
      if (activeWSRef.current instanceof CCCWebSocket) {
        msg.info.pvSan = uciToSan(
          game.fen(),
          msg.info.pv.trim().split(" ")
        ).join(" ");
      }

      const color = msg.info.color as EngineColor;
      const liveInfoState = useLiveInfo.getState();

      const { tcW, tcB } = getTimeControl(liveInfoState.game);
      const tcRef = color === "white" ? tcW : tcB;

      const liveInfos = liveInfoState.liveEngineData[color].liveInfo;
      const previousTimeLeft =
        liveInfos[msg.info.ply - 2]?.info.timeLeft ?? tcRef.tcBase;
      msg.info.timeLeft =
        previousTimeLeft + tcRef.tcIncrement - Number(msg.info.time);

      liveInfoState.updateLiveEngineData(color, msg);
    },
    [game]
  );

  const handleMessage = useCallback(
    function (msg: CCCMessage) {
      const liveInfoState = useLiveInfo.getState();
      const eventState = useEventStore.getState();
      const currentProvider = eventState.activeProvider;

      switch (msg.type) {
        case "eventUpdate":
          eventState.setEvent(currentProvider, msg);
          break;

        case "gameUpdate": {
          game.loadPgn(msg.gameDetails.pgn);

          // Overwrite TC with event data if not present
          const headers = game.getHeaders();
          if (
            eventState.activeProvider === "ccc" &&
            !headers["TimeControl"] &&
            !(headers["WhiteTimeControl"] && headers["BlackTimeControl"])
          ) {
            const eventTC = eventState.activeEvent?.tournamentDetails.tc;
            if (eventTC)
              game.setHeader(
                "TimeControl",
                `${eventTC.init * 60}+${eventTC.incr}`
              );
          }

          liveInfoState.setCurrentMoveNumber(() => -1);

          // Reset kibitzer live infos
          const event = eventState.activeEvent;
          liveInfoState.setLiveEngineData("green", {
            engineInfo: EmptyEngineDefinition,
            liveInfo: event ? loadLiveInfos(event, msg) : [],
          });
          liveInfoState.setLiveEngineData("blue", {
            engineInfo: EmptyEngineDefinition,
            liveInfo: [],
          });
          liveInfoState.setLiveEngineData("red", {
            engineInfo: EmptyEngineDefinition,
            liveInfo: [],
          });

          // Load white + black engine live info
          const { liveInfosBlack, liveInfosWhite } =
            extractLiveInfoFromGame(game);
          const engines =
            eventState.activeEvent?.tournamentDetails.engines ?? [];
          const wEngine =
            engines.find(
              (engine) => engine.id === game.getHeaders()["White"]
            ) ||
            engines.find(
              (engine) => engine.name === game.getHeaders()["White"]
            ) ||
            EmptyEngineDefinition;

          const bEngine =
            engines.find(
              (engine) => engine.id === game.getHeaders()["Black"]
            ) ||
            engines.find(
              (engine) => engine.name === game.getHeaders()["Black"]
            ) ||
            EmptyEngineDefinition;

          liveInfoState.setLiveEngineData("white", {
            liveInfo: liveInfosWhite,
            engineInfo: wEngine,
          });
          liveInfoState.setLiveEngineData("black", {
            liveInfo: liveInfosBlack,
            engineInfo: bEngine,
          });

          liveInfoState.setCurrentMoveNumber(() => -1);
          updateBoard();

          const isChess960 = ["chess960", "fischerandom"].includes(
            game.getHeaders()["Variant"]?.toLowerCase()
          );
          eventState.setGame(msg);
          eventState.setChess960(isChess960);

          liveInfoState.setCurrentFen(game.fen());
          liveInfoState.setMoves(game.history());

          break;
        }

        case "liveInfo": {
          handleLiveInfo(msg);
          updateBoard();
          break;
        }

        case "eventsListUpdate":
          eventState.setEventList(currentProvider, msg);
          break;

        case "clocks":
          liveInfoState.setClocks((color) =>
            color === "white" ? Number(msg.wtime) : Number(msg.btime)
          );
          break;

        case "newMove": {
          const from = msg.move.slice(0, 2) as Square;
          const to = msg.move.slice(2, 4) as Square;
          const promo = msg.move?.[4];

          game.move({ from, to, promotion: promo });
          liveInfoState.setCurrentFen(
            game.fenAt(liveInfoState.currentMoveNumber)
          );
          liveInfoState.setMoves(game.history());
          updateBoard(true);

          break;
        }

        case "kibitzer":
          liveInfoState.setLiveEngineData(msg.color as EngineColor, {
            engineInfo: msg.engine,
          });
          updateBoard(true);
          break;

        case "result":
          game.setHeader("Termination", msg.reason);
          game.setHeader("Result", msg.score);
          updateBoard(true);
          break;
      }
    },
    [game, handleLiveInfo, updateBoard]
  );

  useEffect(() => {
    const newWS = wsByProvider[activeProvider];
    const { pendingEventId } = useEventStore.getState();

    if (activeWSRef.current !== newWS) {
      activeWSRef.current.disconnect();
      activeWSRef.current = newWS;
    }

    if (!newWS.isConnected()) {
      newWS.connect(
        handleMessage,
        initialEvent.current ?? pendingEventId ?? undefined,
        initialGame.current ?? undefined
      );
      initialEvent.current = null;
      initialGame.current = null;
    } else {
      newWS.setHandler(handleMessage);
    }

    const requestEvent = (gameNr?: string, eventNr?: string) => {
      const message: SocketMessageFromClient = { type: "requestEvent" };
      if (gameNr) message["gameNr"] = gameNr;
      if (eventNr) message["eventNr"] = eventNr;
      newWS.send(message);
    };

    useEventStore.getState().setRequestEvent(requestEvent);
  }, [activeProvider, handleMessage]);

  useEffect(() => {
    const passiveProvider = _initialProvider === "ccc" ? "tcec" : "ccc";
    const passiveWS = wsByProvider[passiveProvider];
    const eventState = useEventStore.getState();

    if (!eventState.providerData[passiveProvider]?.eventList) {
      passiveWS.fetchEventList((msg) => {
        useEventStore.getState().setEventList(passiveProvider, msg);
      });
    }
  }, []);

  useEffect(() => {
    return useLiveInfo.subscribe(
      (state) => state.currentMoveNumber,
      () => updateBoard(true)
    );
  }, [updateBoard]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        !activeWSRef.current.isConnected()
      ) {
        const { activeProvider, activeEvent, activeGame } =
          useEventStore.getState();
        const ws = wsByProvider[activeProvider];

        const gameNr =
          activeGame && !activeGame.gameDetails.live
            ? String(activeGame.gameDetails.gameNr)
            : undefined;
        ws.connect(handleMessage, activeEvent?.tournamentDetails.tNr, gameNr);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [handleMessage]);

  useEffect(() => {
    const eventState = useEventStore.getState();
    const eventList = eventState.providerData[activeProvider]?.eventList;
    if (!activeEvent || !eventList || eventState.pendingEventId) return;

    const eventExists = eventList.events.some(
      (event) =>
        String(event.id).toLowerCase() ===
        activeEvent.tournamentDetails.tNr.toLowerCase()
    );
    if (!eventExists) {
      eventState.requestEvent(undefined, String(eventList.events[0]?.id));
    }
  }, [activeEvent, activeProvider]);

  const isMobile = useMediaQuery({ maxWidth: 775 });

  return (
    <div className="boardWindow">
      {isMobile && <EngineMinimal color="black" className="borderRadiusTop" />}
      <div className="boardWrapper">
        {Board}

        <GameResultOverlay />
      </div>

      <LiveMoveList />
      {isMobile && (
        <EngineMinimal color="white" className="borderRadiusBottom" />
      )}
    </div>
  );
});
