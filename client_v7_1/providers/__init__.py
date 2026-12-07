"""Provider registry and the three v3 engine modes.

api:    Serper burns first, SerpApi is the backup, zero-cost is the safety net.
hybrid: Maps discovery uses API credits, organic verification runs zero-cost.
free:   everything runs on the zero-cost DuckDuckGo provider.
"""

from providers.base import (
    AllProvidersFailed,
    AuthError,
    ProviderError,
    ProviderUnavailable,
    QuotaError,
    SearchProvider,
    Waterfall,
)
from providers.serper_provider import SerperProvider
from providers.serpapi_provider import SerpApiProvider
from providers.zero_cost_provider import ZeroCostProvider

PROVIDER_ORDER = ("serper", "serpapi")
ENGINE_MODES = ("api", "hybrid", "free")


def _delay(config):
    try:
        return float(config.get("request_delay") or 0)
    except (TypeError, ValueError):
        return 0.0


def _api_providers(config, on_dead, on_call, delay):
    providers = []
    for key in config.get("serper_keys") or []:
        providers.append(
            SerperProvider(key, on_dead=on_dead, min_interval=delay, on_call=on_call)
        )
    for key in config.get("serpapi_keys") or []:
        providers.append(
            SerpApiProvider(key, on_dead=on_dead, min_interval=delay, on_call=on_call)
        )
    return providers


def _zero(config, on_dead, on_call, delay, zero_text_search=None):
    if zero_text_search is None:
        zero_text_search = config.get("_zero_text_search")
    return ZeroCostProvider(
        on_dead=on_dead,
        min_interval=delay,
        on_call=on_call,
        text_search=zero_text_search,
    )


def build_providers(
    config,
    on_dead=None,
    on_call=None,
    mode="api",
    kind="maps",
    zero_text_search=None,
):
    """Return the provider list for one mode and one request kind."""
    mode = str(mode or config.get("mode") or "api").strip().lower()
    if mode not in ENGINE_MODES:
        mode = "api"
    delay = _delay(config)
    zero = _zero(config, on_dead, on_call, delay, zero_text_search=zero_text_search)
    if mode == "free":
        return [zero]
    providers = _api_providers(config, on_dead, on_call, delay)
    if mode == "hybrid" and kind == "organic":
        return [zero]
    providers.append(zero)
    return providers


def build_waterfall(config, logger=None, on_dead=None, on_call=None, mode="api", zero_text_search=None):
    return Waterfall(
        build_providers(
            config,
            on_dead=on_dead,
            on_call=on_call,
            mode=mode,
            kind="maps",
            zero_text_search=zero_text_search,
        ),
        logger=logger,
    )


def build_waterfalls(
    config,
    logger=None,
    on_dead=None,
    on_call=None,
    mode="api",
    zero_text_search=None,
):
    """Return (maps_waterfall, organic_waterfall) for the selected engine mode."""
    maps = Waterfall(
        build_providers(
            config,
            on_dead=on_dead,
            on_call=on_call,
            mode=mode,
            kind="maps",
            zero_text_search=zero_text_search,
        ),
        logger=logger,
    )
    organic = Waterfall(
        build_providers(
            config,
            on_dead=on_dead,
            on_call=on_call,
            mode=mode,
            kind="organic",
            zero_text_search=zero_text_search,
        ),
        logger=logger,
    )
    return maps, organic
