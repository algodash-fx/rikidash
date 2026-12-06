#!/usr/bin/env python3
"""
RikiDash - récupération des données MoonX.

Ce script est lancé une fois par jour à 18 h (heure suisse) par GitHub Actions (et à la main sur ton PC
pour tester). Il interroge le connecteur MCP de MoonX (https://api.moon-x.io/mcp)
en LECTURE SEULE : solde, positions ouvertes, historique des trades et, si le
connecteur le propose, historique des dépôts et retraits. Il écrit
ensuite data/dashboard.json, le seul fichier lu par le dashboard.

La clé du connecteur vient de la variable MOONX_MCP_TOKEN (secret GitHub) ou d'un
fichier .env local. Elle n'est jamais écrite dans le fichier de données ni dans
les journaux.

Sécurité : la clé MoonX permet aussi de passer des ordres. Ce script n'appelle
que les outils dont le nom commence par un verbe de lecture (get, list…) et que
le serveur ne déclare pas comme modifiant le compte. Tout le reste est refusé.

Utilisation :
    python scripts/fetch_moonx.py               # données réelles
    python scripts/fetch_moonx.py --sample      # données d'exemple (sans MoonX)
    python scripts/fetch_moonx.py --list-tools  # liste des outils du connecteur
    python scripts/fetch_moonx.py --dump        # réponses brutes dans debug/ (diagnostic)

Aucune dépendance : uniquement la bibliothèque standard de Python.
"""

import argparse
import json
import os
import random
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "data" / "dashboard.json"
DEBUG_DIR = ROOT / "debug"
DEFAULT_MCP_URL = "https://api.moon-x.io/mcp"
PROTOCOL_VERSION = "2025-06-18"
TIMEOUT_S = 40
MAX_TRADES = 5000          # trades fermés conservés dans le fichier
MAX_PAGES = 30             # pages d'historique lues au maximum par passage
CURRENCY = "USDT"

# Premier mot d'un nom d'outil qui signale une action : ces outils ne sont JAMAIS appelés.
WRITE_VERBS = {
    "place", "open", "close", "cancel", "modify", "update", "set", "create", "delete", "remove",
    "add", "edit", "transfer", "withdraw", "deposit", "copy", "follow", "unfollow", "start", "stop",
    "buy", "sell", "submit", "execute", "enable", "disable", "change", "move", "reset", "send",
    "subscribe", "unsubscribe", "approve", "confirm", "claim", "convert", "swap",
}


class MoonxError(Exception):
    """Erreur classée par code, pour que le dashboard affiche un message adapté."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code        # AUTH | RATE_LIMIT | UNAVAILABLE | FORMAT | CONFIG
        self.message = message


# ---------------------------------------------------------------- configuration

def load_env_file(path):
    """Charge un fichier .env (CLE=valeur) sans écraser l'environnement existant."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def mcp_url():
    """Adresse du connecteur avec la clé. La clé peut être donnée seule ou dans l'adresse complète."""
    token = os.environ.get("MOONX_MCP_TOKEN", "").strip()
    base = os.environ.get("MOONX_MCP_URL", "").strip() or DEFAULT_MCP_URL
    if token.startswith("http"):
        return token                      # adresse complète copiée depuis MoonX
    if "token=" in base:
        return base
    if not token:
        raise MoonxError("CONFIG", "MOONX_MCP_TOKEN est vide : ajoute la clé du connecteur MoonX.")
    return base + ("&" if "?" in base else "?") + "token=" + urllib.parse.quote(token, safe="")


# ------------------------------------------------------------- client MCP (HTTP)

class McpClient:
    """Client minimal du protocole MCP sur HTTP (JSON-RPC, réponses JSON ou flux SSE)."""

    def __init__(self, url):
        self.url = url
        self.session_id = None
        self.next_id = 1

    def _post(self, payload):
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "User-Agent": "RikiDash/1.0",
            "MCP-Protocol-Version": PROTOCOL_VERSION,
        }
        if self.session_id:
            headers["Mcp-Session-Id"] = self.session_id
        request = urllib.request.Request(self.url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
                session = response.headers.get("Mcp-Session-Id")
                if session:
                    self.session_id = session
                body = response.read().decode("utf-8", errors="replace")
                return response.headers.get("Content-Type", ""), body
        except urllib.error.HTTPError as error:
            # Le message d'erreur ne contient jamais l'adresse (elle porte la clé).
            if error.code in (401, 403):
                raise MoonxError("AUTH", f"MoonX refuse la clé (HTTP {error.code}).")
            if error.code == 429:
                raise MoonxError("RATE_LIMIT", "MoonX limite les requêtes (HTTP 429).")
            raise MoonxError("UNAVAILABLE", f"MoonX a répondu HTTP {error.code}.")
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            reason = getattr(error, "reason", error)
            raise MoonxError("UNAVAILABLE", f"MoonX injoignable ({type(reason).__name__}).")

    @staticmethod
    def _messages(content_type, body):
        """Messages JSON-RPC contenus dans une réponse JSON ou un flux SSE."""
        if "text/event-stream" in content_type or body.lstrip().startswith(("event:", "data:")):
            messages, data = [], []
            for line in body.splitlines() + [""]:
                if line.startswith("data:"):
                    data.append(line[5:].strip())
                elif not line.strip() and data:
                    try:
                        messages.append(json.loads("\n".join(data)))
                    except ValueError:
                        pass
                    data = []
            return messages
        if not body.strip():
            return []
        try:
            parsed = json.loads(body)
        except ValueError:
            raise MoonxError("FORMAT", "Réponse du connecteur illisible (ni JSON, ni flux SSE).")
        return parsed if isinstance(parsed, list) else [parsed]

    def request(self, method, params=None):
        request_id = self.next_id
        self.next_id += 1
        payload = {"jsonrpc": "2.0", "id": request_id, "method": method}
        if params is not None:
            payload["params"] = params
        content_type, body = self._post(payload)
        for message in self._messages(content_type, body):
            if message.get("id") != request_id:
                continue
            if "error" in message:
                error = message["error"] or {}
                text = str(error.get("message", "erreur inconnue"))
                low = text.lower()
                if any(word in low for word in ("unauthor", "forbidden", "invalid token", "expired", "auth")):
                    raise MoonxError("AUTH", f"MoonX refuse la clé : {text[:160]}")
                if "rate" in low or "too many" in low:
                    raise MoonxError("RATE_LIMIT", text[:160])
                raise MoonxError("FORMAT", f"Erreur du connecteur sur {method} : {text[:200]}")
            return message.get("result") or {}
        raise MoonxError("FORMAT", f"Pas de réponse du connecteur à {method}.")

    def notify(self, method):
        self._post({"jsonrpc": "2.0", "method": method})

    def connect(self):
        self.request("initialize", {
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {"name": "rikidash", "version": "1.0"},
        })
        self.notify("notifications/initialized")

    def list_tools(self):
        tools, cursor = [], None
        for _ in range(10):
            result = self.request("tools/list", {"cursor": cursor} if cursor else {})
            tools.extend(result.get("tools") or [])
            cursor = result.get("nextCursor")
            if not cursor:
                break
        return tools

    def call_read_tool(self, tool, arguments):
        """Appelle un outil, uniquement s'il est en lecture seule (garde-fou)."""
        if not is_read_tool(tool):
            raise MoonxError("CONFIG", f"Outil « {tool.get('name')} » refusé : ce n'est pas un outil de lecture.")
        result = self.request("tools/call", {"name": tool["name"], "arguments": arguments})
        return parse_tool_result(tool["name"], result)


# --------------------------------------------------------- choix des outils

def name_words(name):
    """« getTradeHistory » / « get_trade_history » -> ["get", "trade", "history"]."""
    spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name or "")
    return [w for w in re.split(r"[^a-zA-Z0-9]+", spaced.lower()) if w]


# Seuls les outils dont le nom commence par un de ces verbes de lecture peuvent être appelés
# (liste blanche : un nouveau verbe d'action inconnu, comme « clear », est refusé d'office).
READ_VERBS = {"get", "list", "fetch", "show", "read", "view", "query", "search", "describe"}


def is_read_tool(tool):
    words = name_words(tool.get("name"))
    if not words or words[0] not in READ_VERBS or words[0] in WRITE_VERBS:
        return False
    if any(w in WRITE_VERBS for w in words[1:2]) and words[1] not in ("open", "closed"):
        return False                              # « get_cancel_… », « list_create_… » : refusés par prudence
    if words in (["trade"], ["order"]):          # « trade » / « order » seuls : outils d'action
        return False
    hints = tool.get("annotations") or {}
    if hints.get("readOnlyHint") is False or hints.get("destructiveHint") is True:
        return False
    return True


ROLE_WORDS = {
    "account": (["balance", "balances", "account", "wallet", "wallets", "portfolio", "equity", "summary", "overview"],
                ["history", "position", "positions", "order", "orders", "trader", "traders", "copy",
                 "deposit", "deposits", "withdrawal", "withdrawals", "address", "funding"]),
    "positions": (["position", "positions", "open"],
                  ["history", "closed", "pending", "order", "orders", "trader", "traders", "copy", "copied"]),
    "history": (["history", "closed", "trades", "fills", "executions", "deals"],
                ["pending", "deposit", "deposits", "withdrawal", "withdrawals", "transfer", "transfers", "trader", "traders", "funding"]),
    # Dépôts et retraits (facultatif) : les virements internes entre portefeuilles ne sont pas des dépôts.
    # « funding » est exclu : sur les contrats perpétuels, ce sont les frais de financement.
    "deposits": (["deposit", "deposits", "withdrawal", "withdrawals", "withdraw"],
                 ["address", "addresses", "network", "networks", "transfer", "transfers", "trade", "trades", "funding",
                  "position", "positions", "order", "orders", "limit", "limits", "fee", "fees",
                  "options", "option", "link", "links", "method", "methods", "moonpay"]),
}
OPTIONAL_ROLES = {"deposits"}


def pick_tools(tools):
    """
    Associe à chaque rôle (compte, positions, historique, dépôts) les outils de lecture
    les plus probables. Plusieurs outils à égalité sont tous gardés : MoonX sépare par
    exemple les positions futures (crypto) et forex/CFD (or, indices, devises).
    MOONX_TOOLS force un choix : « history=outil_a+outil_b,positions=outil_c ».
    """
    overrides = {}
    for item in os.environ.get("MOONX_TOOLS", "").split(","):
        if "=" in item:
            role, names = item.split("=", 1)
            overrides[role.strip()] = [n.strip() for n in names.split("+") if n.strip()]

    readable = [t for t in tools if is_read_tool(t)]
    by_name = {t["name"]: t for t in readable}
    chosen = {}
    for role, (wanted, unwanted) in ROLE_WORDS.items():
        if role in overrides:
            missing = [n for n in overrides[role] if n not in by_name]
            if missing:
                raise MoonxError("CONFIG", f"MOONX_TOOLS : l'outil « {missing[0]} » n'existe pas ou n'est pas en lecture.")
            chosen[role] = [by_name[n] for n in overrides[role]]
            continue
        scored = []
        for tool in readable:
            words = set(name_words(tool["name"]))
            score = 3 * len(words & set(wanted)) - 4 * len(words & set(unwanted))
            if score > 0:
                scored.append((score, tool))
        if scored:
            best = max(score for score, _ in scored)
            chosen[role] = [tool for score, tool in scored if score == best]
    return chosen


def build_arguments(tool, role, page=None):
    """Arguments d'appel déduits du schéma de l'outil : grande limite, pagination, statut."""
    schema = tool.get("inputSchema") or {}
    props = schema.get("properties") or {}
    args = {}
    for key, spec in props.items():
        low = key.lower().replace("_", "")
        spec = spec or {}
        enum = [str(v) for v in (spec.get("enum") or [])]
        if low in ("limit", "pagesize", "count", "size", "perpage", "max", "maxresults"):
            args[key] = min(int(spec.get("maximum") or 500), 1000)
        elif low in ("page", "pagenumber", "pageno") and page is not None:
            args[key] = page + (0 if spec.get("minimum") == 0 else 1)
        elif low == "offset" and page is not None:
            args[key] = page * min(int((props.get("limit") or {}).get("maximum") or 500), 1000)
        elif low in ("status", "state", "type") and enum:
            target = {"positions": ("open", "active", "opened"), "history": ("closed", "history", "filled", "done"),
                      "deposits": ("all", "completed", "success", "done")}.get(role, ())
            match = [v for v in enum if v.lower() in target]
            if match:
                args[key] = match[0]
            elif key in (schema.get("required") or []):
                args[key] = enum[0]
        elif low in ("days", "lookbackdays", "period") and spec.get("type") in ("integer", "number"):
            args[key] = int(spec.get("maximum") or 365)
    return args


def paginated(tool):
    props = {k.lower().replace("_", "") for k in ((tool.get("inputSchema") or {}).get("properties") or {})}
    return bool(props & {"page", "pagenumber", "pageno", "offset"})


def parse_tool_result(name, result):
    """Contenu d'un résultat d'outil : JSON structuré si possible, sinon texte."""
    if result.get("isError"):
        text = " ".join(c.get("text", "") for c in result.get("content") or [] if isinstance(c, dict))
        raise MoonxError("FORMAT", f"L'outil {name} a renvoyé une erreur : {text[:200]}")
    if result.get("structuredContent") is not None:
        return result["structuredContent"]
    texts = [c.get("text", "") for c in result.get("content") or [] if isinstance(c, dict) and c.get("type") == "text"]
    for text in texts:
        try:
            return json.loads(text)
        except ValueError:
            continue
    return "\n".join(texts)


# ------------------------------------------------------------- normalisation

def norm_key(key):
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


def pick(item, *names):
    """Première valeur non vide parmi plusieurs noms de champ possibles (camelCase ou snake_case)."""
    keys = {norm_key(k): v for k, v in item.items()}
    for name in names:
        value = keys.get(norm_key(name))
        if value not in (None, ""):
            return value
    return None


def num(value):
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).replace(",", "").replace(" ", "").replace("%", "").replace("$", ""))
    except ValueError:
        return None


def to_iso(value):
    """Horodatage (secondes, millisecondes ou texte ISO) -> « 2026-12-03T10:15:00Z »."""
    if value in (None, ""):
        return None
    number = num(value) if not isinstance(value, str) or re.fullmatch(r"\d+(\.\d+)?", value.strip()) else None
    try:
        if number is not None:
            while number > 1e11:          # millisecondes ou microsecondes
                number /= 1000
            moment = datetime.fromtimestamp(number, tz=timezone.utc)
        else:
            text = str(value).strip().replace("Z", "+00:00")
            moment = datetime.fromisoformat(text.replace(" ", "T", 1) if "T" not in text else text)
            if moment.tzinfo is None:
                moment = moment.replace(tzinfo=timezone.utc)
        return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (ValueError, OverflowError, OSError):
        return None


def side_of(item):
    raw = pick(item, "side", "direction", "positionSide", "position_side", "type", "action", "orderSide")
    text = str(raw or "").lower()
    if any(w in text for w in ("short", "sell", "ask")) or text == "-1":
        return "short"
    if any(w in text for w in ("long", "buy", "bid")) or text == "1":
        return "long"
    size = num(pick(item, "size", "quantity", "qty", "amount", "volume"))
    return "short" if size is not None and size < 0 else "long"


def symbol_of(item):
    value = pick(item, "symbol", "instrument", "pair", "market", "asset", "ticker", "contract", "coin", "name")
    return str(value or "?").upper().replace("-PERP", "").strip()


def normalize_trade(item):
    """Trade fermé au format du dashboard, ou None s'il manque l'essentiel."""
    pnl = num(pick(item, "netPnl", "net_pnl", "netProfit", "realizedPnl", "realized_pnl", "realisedPnl",
                   "closedPnl", "pnl", "profit", "profitLoss", "pl", "result"))
    close_time = to_iso(pick(item, "closeTime", "closedAt", "close_time", "closed_at", "exitTime", "closeDate",
                             "updatedAt", "time", "timestamp", "date"))
    if pnl is None or not close_time:
        return None
    open_time = to_iso(pick(item, "openTime", "openedAt", "open_time", "opened_at", "entryTime", "openDate", "createdAt"))
    trade = {
        "id": str(pick(item, "id", "positionId", "position_id", "tradeId", "trade_id", "orderId", "order_id", "ticket")
                  or f"{symbol_of(item)}-{close_time}-{pnl}"),
        "symbol": symbol_of(item),
        "side": side_of(item),
        "leverage": num(pick(item, "leverage", "lev", "multiplier")),
        "margin": num(pick(item, "margin", "initialMargin", "initial_margin", "collateral", "invested", "cost")),
        "size": num(pick(item, "size", "quantity", "qty", "amount", "volume", "lots")),
        "entryPrice": num(pick(item, "entryPrice", "entry_price", "openPrice", "open_price", "avgEntryPrice", "avgOpenPrice", "priceOpen")),
        "exitPrice": num(pick(item, "exitPrice", "exit_price", "closePrice", "close_price", "avgClosePrice", "priceClose")),
        "fees": num(pick(item, "fees", "fee", "feeAmount", "fee_amount", "commission", "commissions")),
        "pnl": round(pnl, 4),
        "openTime": open_time,
        "closeTime": close_time,
    }
    if trade["size"] is None:
        trade["size"] = num(pick(item, "lots"))
    meta = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
    if not trade["fees"]:
        parts = [num(meta.get(k)) for k in ("feeAmount", "closeFeeAmount", "feeMarkupAmount", "closeFeeMarkupAmount")]
        parts = [x for x in parts if x]
        if parts:
            trade["fees"] = round(sum(parts), 6)
    if trade["size"] is not None:
        trade["size"] = abs(trade["size"])
    return trade


def combine_partials(items):
    """
    Trades fermés, clôtures partielles regroupées. MoonX écrit chaque clôture partielle
    sur sa propre ligne (avec le positionId de la position d'origine) ; la ligne de la
    position ne couvre que ce qui restait ouvert. On les additionne pour obtenir un seul
    trade par position (l'identifiant reste celui de la position, ce qui évite les doublons
    lors de la fusion avec l'historique déjà publié).
    """
    groups = {}
    for item in items:
        trade = normalize_trade(item)
        if trade:
            key = str(pick(item, "positionId", "position_id") or trade["id"])
            groups.setdefault(key, []).append(trade)
    trades = []
    for key, parts in groups.items():
        if len(parts) == 1:
            trade = dict(parts[0], id=key)
            trades.append(trade)
            continue
        base = next((t for t in parts if t["id"] == key), max(parts, key=lambda t: t["closeTime"]))
        sized = [t for t in parts if t["size"] and t["exitPrice"]]
        total_size = sum(t["size"] for t in sized)

        def total(field):
            values = [t[field] for t in parts if t[field] is not None]
            return round(sum(values), 6) if values else None

        trades.append(dict(base, id=key,
                           pnl=round(sum(t["pnl"] for t in parts), 4),
                           fees=total("fees"), margin=total("margin"), size=total("size"),
                           exitPrice=(sum(t["exitPrice"] * t["size"] for t in sized) / total_size) if total_size else base["exitPrice"],
                           openTime=min((t["openTime"] for t in parts if t["openTime"]), default=None),
                           closeTime=max(t["closeTime"] for t in parts),
                           partials=len(parts) - 1))
    return trades


def normalize_position(item):
    position = {
        "id": str(pick(item, "id", "positionId", "position_id", "orderId", "ticket") or ""),
        "symbol": symbol_of(item),
        "side": side_of(item),
        "leverage": num(pick(item, "leverage", "lev", "multiplier")),
        "margin": num(pick(item, "margin", "initialMargin", "initial_margin", "collateral", "invested", "cost")),
        "size": num(pick(item, "size", "quantity", "qty", "amount", "volume", "lots")),
        "entryPrice": num(pick(item, "entryPrice", "entry_price", "openPrice", "open_price", "avgEntryPrice", "avgOpenPrice")),
        "markPrice": num(pick(item, "markPrice", "mark_price", "currentPrice", "current_price", "lastPrice", "price", "marketPrice")),
        "pnl": num(pick(item, "unrealizedPnl", "unrealized_pnl", "unrealisedPnl", "upnl", "floatingPnl", "floating_pnl",
                        "pnl", "profit", "profitLoss", "pl")) or 0.0,
        "takeProfit": num(pick(item, "takeProfit", "take_profit", "tp", "tpPrice")),
        "stopLoss": num(pick(item, "stopLoss", "stop_loss", "sl", "slPrice")),
        "liquidationPrice": num(pick(item, "liquidationPrice", "liquidation_price", "liqPrice")),
        "openTime": to_iso(pick(item, "openTime", "openedAt", "open_time", "opened_at", "createdAt", "timestamp")),
    }
    if position["size"] is not None:
        position["size"] = abs(position["size"])
    return position


STABLE_ASSETS = {"USDT", "USDC", "USD", "BUSD", "FDUSD", "DAI", "TUSD"}
FAILED_WORDS = ("fail", "cancel", "reject", "refus", "expire", "revert")


def normalize_deposit(item):
    """Dépôt ou retrait au format du dashboard, ou None (montant / date absents, opération échouée)."""
    amount = num(pick(item, "amount", "quantity", "qty", "value", "size", "total", "netAmount", "net_amount"))
    time = to_iso(pick(item, "completedAt", "completed_at", "createdAt", "created_at", "time", "timestamp",
                       "date", "updatedAt", "insertTime", "applyTime"))
    if amount is None or not time:
        return None
    status = str(pick(item, "status", "state") or "").lower()
    if any(word in status for word in FAILED_WORDS):
        return None
    kind = str(pick(item, "type", "direction", "kind", "side", "category", "transactionType", "transaction_type") or "").lower()
    if "withdraw" in kind or kind == "out" or (not kind and amount < 0):
        kind = "withdrawal"
    elif "deposit" in kind or kind in ("in", ""):
        kind = "deposit"
    else:
        return None             # bonus, commission, frais… : ni dépôt ni retrait
    asset = str(pick(item, "asset", "currency", "coin", "token", "symbol") or CURRENCY).upper()
    usd = num(pick(item, "usdtValue", "usdt_value", "usdValue", "usd_value", "valueUsdt", "amountUsd", "amount_usd"))
    value = abs(usd) if usd is not None else (abs(amount) if asset in STABLE_ASSETS else None)
    return {
        "id": str(pick(item, "id", "txId", "txid", "tx_id", "txHash", "tx_hash", "hash", "orderId", "order_id")
                  or f"{kind}-{time}-{abs(amount)}"),
        "type": kind,
        "amount": round(abs(amount), 8),
        "asset": asset,
        "value": round(value, 2) if value is not None else None,
        "status": status or None,
        "time": time,
    }


def find_lists(payload):
    """Toutes les listes d'objets contenues dans une réponse, de la plus longue à la plus courte."""
    found = []

    def walk(node):
        if isinstance(node, list):
            if node and all(isinstance(x, dict) for x in node):
                found.append(node)
            for x in node:
                walk(x)
        elif isinstance(node, dict):
            for value in node.values():
                walk(value)

    walk(payload)
    return sorted(found, key=len, reverse=True)


def extract_account(payload):
    """Solde total, équité et détail par portefeuille (spot / futures / forex)."""
    if not isinstance(payload, (dict, list)):
        raise MoonxError("FORMAT", "Le solde du compte n'a pas été trouvé dans la réponse de MoonX.")
    root = payload if isinstance(payload, dict) else {"items": payload}
    # MoonX « Unified Balance » : un seul solde USDT partagé par spot, futures et forex.
    unified = root.get("unifiedBalance") if isinstance(root.get("unifiedBalance"), dict) else None
    if unified and unified.get("enabled") is not False and num(unified.get("total")) is not None:
        return {"label": "Compte MoonX", "currency": CURRENCY, "balance": round(num(unified["total"]), 2),
                "equity": None, "wallets": []}
    balance_keys = ("totalBalance", "total_balance", "totalEquityUsdt", "totalUsdt", "balance", "walletBalance",
                    "wallet_balance", "total", "available", "amount")
    equity_keys = ("totalEquity", "total_equity", "equity", "netValue", "accountValue")

    wallets = []
    for items in find_lists(root):
        for item in items:
            value = num(pick(item, *balance_keys))
            if value is not None:
                name = pick(item, "wallet", "walletType", "type", "account", "accountType", "name", "currency", "asset")
                wallets.append({"name": str(name or "Portefeuille").capitalize(), "balance": round(value, 2),
                                "equity": num(pick(item, *equity_keys))})
        if wallets:
            break

    balance = num(pick(root, "totalBalance", "total_balance", "totalEquityUsdt", "totalUsdt", "balance", "walletBalance", "total"))
    equity = num(pick(root, *equity_keys))
    if balance is None and wallets:
        balance = sum(w["balance"] for w in wallets)
        if all(w["equity"] is not None for w in wallets):
            equity = sum(w["equity"] for w in wallets)
    if balance is None:
        raise MoonxError("FORMAT", "Le solde du compte n'a pas été trouvé dans la réponse de MoonX.")
    return {
        "label": "Compte MoonX",
        "currency": CURRENCY,
        "balance": round(balance, 2),
        "equity": round(equity, 2) if equity is not None else None,
        "wallets": wallets,
    }


# ----------------------------------------------------------------- récupération

def fetch_role(client, tool, role):
    """Appelle un outil de lecture, avec pagination si son schéma la propose."""
    if not paginated(tool):
        return [client.call_read_tool(tool, build_arguments(tool, role))]
    pages, previous_first = [], None
    for page in range(MAX_PAGES):
        payload = client.call_read_tool(tool, build_arguments(tool, role, page))
        lists = find_lists(payload)
        items = lists[0] if lists else []
        if not items or items[0] == previous_first:
            break
        pages.append(payload)
        previous_first = items[0]
        if len(items) < (build_arguments(tool, role, page).get("limit") or 50):
            break
    return pages


def fetch_live():
    client = McpClient(mcp_url())
    client.connect()
    tools = client.list_tools()
    chosen = pick_tools(tools)
    missing = [role for role in ROLE_WORDS if role not in chosen and role not in OPTIONAL_ROLES]
    if missing:
        raise MoonxError("FORMAT", "Outils MoonX introuvables pour : " + ", ".join(missing) +
                         ". Lance --list-tools puis renseigne MOONX_TOOLS.")

    account = extract_account(fetch_role(client, chosen["account"][0], "account")[0])

    def items_of(role, normalize):
        found = []
        for tool in chosen[role]:
            raw = []
            for payload in fetch_role(client, tool, role):
                for items in find_lists(payload)[:1]:
                    raw += items
            found += normalize(raw)
        return found

    def each(normalize):
        return lambda raw: [x for x in (normalize(item) for item in raw) if x]

    positions = items_of("positions", each(normalize_position))
    trades = items_of("history", combine_partials)

    # Dépôts : facultatif. Sans outil adapté (ou en cas d'erreur), on garde ceux déjà connus.
    deposits = None
    if "deposits" in chosen:
        try:
            deposits = items_of("deposits", each(normalize_deposit))
        except MoonxError as error:
            print(f"Dépôts non récupérés : {error.message}", file=sys.stderr)
            deposits = None
    return account, positions, trades, deposits, {role: [t["name"] for t in tools] for role, tools in chosen.items()}


# --------------------------------------------------------------- données d'exemple

def sample_data():
    """Données fictives réalistes, pour voir le dashboard sans MoonX."""
    rng = random.Random(42)
    markets = [  # symbole, prix, volatilité relative, levier, poids, sens (S1 vend, S2 achète, S3 les deux)
        ("BTCUSDT", 97000, 0.012, 10, 3, "short"), ("ETHUSDT", 3600, 0.016, 10, 3, "short"),
        ("SOLUSDT", 230, 0.025, 10, 2, "short"), ("XRPUSDT", 2.3, 0.025, 10, 2, "short"),
        ("DOGEUSDT", 0.38, 0.03, 10, 1, "short"), ("ADAUSDT", 1.05, 0.028, 10, 1, "short"),
        ("XAUUSD", 2650, 0.006, 50, 3, "long"), ("NAS100", 21000, 0.008, 50, 2, "long"), ("USOIL", 70, 0.012, 50, 2, "long"),
        ("EURUSD", 1.055, 0.003, 100, 1, None), ("GBPUSD", 1.27, 0.003, 100, 1, None),
        ("USDCAD", 1.40, 0.003, 100, 1, None), ("AUDUSD", 0.64, 0.004, 100, 1, None),
    ]
    weights = [m[4] for m in markets]
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    start = now - timedelta(days=150)
    # Dépôts d'exemple : 1000 au départ, 500 au 60e jour, un retrait de 200 au 110e jour.
    flows = {0: ("deposit", 1000.0), 60: ("deposit", 500.0), 110: ("withdrawal", 200.0)}
    trades, deposits, balance = [], [], 0.0
    day = start
    while day < now:
        index = (day - start).days
        if index in flows:
            kind, amount = flows[index]
            balance += amount if kind == "deposit" else -amount
            deposits.append({"id": f"D{len(deposits) + 1:03d}", "type": kind, "amount": amount, "asset": "USDT",
                             "value": amount, "status": "completed",
                             "time": (day + timedelta(hours=8)).strftime("%Y-%m-%dT%H:%M:%SZ")})
        for _ in range(rng.choice([0, 1, 1, 2, 2, 3, 4])):
            symbol, price, vol, lev, _, fixed_side = rng.choices(markets, weights)[0]
            opened = day + timedelta(minutes=rng.randint(600, 1300))
            closed = opened + timedelta(minutes=rng.randint(8, 2600))
            if closed >= now:
                continue
            side = fixed_side or rng.choice(["long", "short"])
            margin = round(balance * rng.uniform(0.03, 0.08), 2)
            move = rng.gauss(vol / 9, vol / 4)                     # léger avantage, comme une stratégie rentable
            entry = price * rng.uniform(0.85, 1.1)
            exit_ = entry * (1 + (move if side == "long" else -move))
            fees = round(margin * lev * 0.0004, 2)
            pnl = round(margin * lev * move - fees, 2)
            balance += pnl
            trades.append({
                "id": f"S{len(trades) + 1:05d}", "symbol": symbol, "side": side, "leverage": lev, "margin": margin,
                "size": round(margin * lev / entry, 6), "entryPrice": round(entry, 5), "exitPrice": round(exit_, 5),
                "fees": fees, "pnl": pnl,
                "openTime": opened.strftime("%Y-%m-%dT%H:%M:%SZ"), "closeTime": closed.strftime("%Y-%m-%dT%H:%M:%SZ"),
            })
        day += timedelta(days=1)

    positions = []
    for symbol, price, vol, lev, _, fixed_side in (markets[0], markets[6], markets[9]):   # une par stratégie
        side = fixed_side or rng.choice(["long", "short"])
        margin = round(balance * rng.uniform(0.03, 0.07), 2)
        entry = price * rng.uniform(0.97, 1.03)
        move = rng.gauss(0.001, vol / 3)
        mark = entry * (1 + move)
        pnl = round(margin * lev * (move if side == "long" else -move), 2)
        positions.append({
            "id": f"P{symbol}", "symbol": symbol, "side": side, "leverage": lev, "margin": margin,
            "size": round(margin * lev / entry, 6), "entryPrice": round(entry, 5), "markPrice": round(mark, 5), "pnl": pnl,
            "takeProfit": round(entry * (1.03 if side == "long" else 0.97), 5),
            "stopLoss": round(entry * (0.99 if side == "long" else 1.01), 5), "liquidationPrice": None,
            "openTime": (now - timedelta(minutes=rng.randint(30, 3000))).strftime("%Y-%m-%dT%H:%M:%SZ"),
        })
    latent = sum(p["pnl"] for p in positions)
    account = {
        "label": "Compte MoonX", "currency": CURRENCY, "balance": round(balance, 2), "equity": round(balance + latent, 2),
        "wallets": [{"name": "Futures", "balance": round(balance * 0.8, 2), "equity": None},
                    {"name": "Forex", "balance": round(balance * 0.2, 2), "equity": None}],
    }
    return account, positions, trades, deposits


# ------------------------------------------------------------------ fichier final

def load_previous(out_path):
    """Dernières données publiées (GitHub Pages) ou locales, pour ne rien perdre en cas de panne."""
    url = os.environ.get("PREVIOUS_DATA_URL")
    if url:
        try:
            with urllib.request.urlopen(url + "?t=" + str(int(datetime.now().timestamp())), timeout=20) as response:
                return json.loads(response.read().decode("utf-8"))
        except Exception:
            pass
    if out_path.exists():
        try:
            return json.loads(out_path.read_text(encoding="utf-8"))
        except ValueError:
            pass
    return None


def merge_items(new, previous, time_key, limit=MAX_TRADES):
    """Ajoute les nouveaux éléments à l'historique déjà connu (l'API peut ne renvoyer que les plus récents)."""
    merged = {t["id"]: t for t in (previous or []) if isinstance(t, dict) and t.get("id")}
    for item in new:
        merged[item["id"]] = item
    items = sorted(merged.values(), key=lambda t: t.get(time_key) or "", reverse=True)
    return items[:limit]


# Version publiée : montants ramenés à un capital de départ fixe (le vrai solde n'est jamais publié).
PUBLIC_BASE = 1000.0
MONEY_FIELDS = {"account": ("balance", "equity"), "trade": ("pnl", "margin", "fees", "size"),
                "position": ("pnl", "margin", "size")}


def scale_items(items, kind, factor):
    out = []
    for item in items or []:
        item = dict(item)
        for field in MONEY_FIELDS[kind]:
            if isinstance(item.get(field), (int, float)):
                item[field] = round(item[field] * factor, 6)
        out.append(item)
    return out


def unscale_previous(previous_trades, new_trades, real_balance, previous_balance):
    """Remet les anciens trades publiés (déjà ramenés à la base) à l'échelle réelle.

    Le rapport réel / publié se lit sur les trades présents des deux côtés ; à défaut, sur le solde."""
    new_by_id = {t["id"]: t for t in new_trades}
    real = published = 0.0
    for t in previous_trades or []:
        twin = new_by_id.get(t.get("id")) if isinstance(t, dict) else None
        if twin and isinstance(t.get("pnl"), (int, float)) and isinstance(twin.get("pnl"), (int, float)):
            real += abs(twin["pnl"]); published += abs(t["pnl"])
    if published > 0:
        ratio = real / published
    elif previous_balance and real_balance:
        ratio = real_balance / previous_balance
    else:
        return []                                  # impossible de remettre à l'échelle : on les ignore
    return scale_items(previous_trades, "trade", ratio)


def make_public(account, positions, trades):
    """Ramène tous les montants à un capital de départ de PUBLIC_BASE USDT (les % ne changent pas)."""
    realized = sum(t["pnl"] for t in trades if isinstance(t.get("pnl"), (int, float)))
    start = (account.get("balance") or 0) - realized
    if start <= 0:
        start = account.get("balance") or 0
    factor = PUBLIC_BASE / start if start > 0 else 0
    public_account = {"label": account.get("label"), "currency": account.get("currency")}
    for field in MONEY_FIELDS["account"]:
        if isinstance(account.get(field), (int, float)):
            public_account[field] = round(account[field] * factor, 6)
    public_account["wallets"] = [
        {"name": w.get("name"), **{f: round(w[f] * factor, 6) if isinstance(w.get(f), (int, float)) else None
                                    for f in MONEY_FIELDS["account"]}}
        for w in account.get("wallets") or []]
    return public_account, scale_items(positions, "position", factor), scale_items(trades, "trade", factor)


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write(out_path, data):
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Récupère les données MoonX pour RikiDash.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="fichier de sortie")
    parser.add_argument("--sample", action="store_true", help="données d'exemple, sans MoonX")
    parser.add_argument("--list-tools", action="store_true", help="liste les outils du connecteur MoonX")
    parser.add_argument("--dump", action="store_true", help="enregistre les réponses brutes dans debug/")
    parser.add_argument("--public", action="store_true",
                        help="version publiée : montants ramenés à un capital de départ de 1 000 USDT")
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):      # accents lisibles dans la console Windows
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    load_env_file(ROOT / ".env")

    if args.sample:
        account, positions, trades, deposits = sample_data()
        write(args.out, {"generatedAt": now_iso(), "sample": True,
                         "status": {"ok": True, "lastSuccessAt": now_iso()},
                         "account": account, "positions": positions, "trades": trades, "deposits": deposits})
        print(f"Données d'exemple écrites : {len(trades)} trades, {len(positions)} positions, "
              f"{len(deposits)} dépôts/retraits -> {args.out}")
        return 0

    if args.list_tools or args.dump:
        try:
            client = McpClient(mcp_url())
            client.connect()
            tools = client.list_tools()
        except MoonxError as error:
            print(f"[{error.code}] {error.message}", file=sys.stderr)
            return 1
        chosen = pick_tools(tools)
        if args.list_tools:
            print(f"{len(tools)} outils sur le connecteur MoonX :\n")
            for tool in tools:
                kind = "lecture " if is_read_tool(tool) else "ACTION  "
                props = ", ".join((tool.get("inputSchema") or {}).get("properties") or {}) or "-"
                description = (tool.get("description") or "").strip().splitlines()[0:1]
                print(f"  [{kind}] {tool['name']}  ({props})")
                if description:
                    print(f"             {description[0][:150]}")
            print("\nOutils retenus :", {role: [t["name"] for t in tools] for role, tools in chosen.items()})
        if args.dump:
            DEBUG_DIR.mkdir(exist_ok=True)
            (DEBUG_DIR / "tools.json").write_text(json.dumps(tools, ensure_ascii=False, indent=1), encoding="utf-8")
            for role, tools in chosen.items():
                for tool in tools:
                    try:
                        payload = fetch_role(client, tool, role)
                    except MoonxError as error:
                        payload = {"erreur": error.message}
                    path = DEBUG_DIR / f"{role}-{tool['name']}.json"
                    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
                    print(f"  {role:<9} <- {tool['name']} : réponse enregistrée dans debug/{path.name}")
        return 0

    previous = load_previous(args.out)
    previous_status = (previous or {}).get("status") or {}
    try:
        account, positions, trades, deposits, tools = fetch_live()
    except MoonxError as error:
        # On garde les dernières données connues et on signale l'erreur au dashboard.
        print(f"[{error.code}] {error.message}", file=sys.stderr)
        data = previous if previous and not previous.get("sample") else {}
        data = {key: value for key, value in data.items() if key in ("account", "positions", "trades", "deposits", "scaled")}
        data.update({"generatedAt": now_iso(), "sample": False,
                     "status": {"ok": False, "code": error.code, "message": error.message,
                                "lastSuccessAt": previous_status.get("lastSuccessAt") if previous and not previous.get("sample") else None}})
        write(args.out, data)
        return 0 if data.get("account") else 1

    real_previous = previous if previous and not previous.get("sample") else {}
    previous_trades = real_previous.get("trades")
    if real_previous.get("scaled"):                # anciennes données publiées : déjà ramenées à la base
        previous_trades = unscale_previous(previous_trades, trades, account.get("balance"),
                                           (real_previous.get("account") or {}).get("balance"))
    trades = merge_items(trades, previous_trades, "closeTime")
    data = {"generatedAt": now_iso(), "sample": False,
            "status": {"ok": True, "lastSuccessAt": now_iso(), "tools": tools},
            "account": account, "positions": positions, "trades": trades}
    if args.public:
        data["account"], data["positions"], data["trades"] = make_public(account, positions, trades)
        data["scaled"] = {"base": PUBLIC_BASE}
    # Dépôts : seulement si MoonX les fournit un jour (aujourd'hui, aucun outil ne le fait).
    if not args.public and (deposits is not None or real_previous.get("deposits") is not None):
        data["deposits"] = merge_items(deposits or [], real_previous.get("deposits"), "time")
    write(args.out, data)
    shown = "masqué (version publiée)" if args.public else account["balance"]
    print(f"OK : solde {shown} {CURRENCY}, {len(positions)} positions, {len(trades)} trades, "
          f"{len(data['deposits']) if 'deposits' in data else 'aucun outil pour les'} dépôts -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
