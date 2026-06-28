"""Single shared slowapi Limiter instance.

Each route file imports `limiter` from here so that the per-endpoint
`@limiter.limit("…")` decorators register against the SAME Limiter that
server.py mounts onto `app.state.limiter` and `SlowAPIMiddleware`. Without
this, route files were creating their own Limiter instances — which works
empirically (slowapi resolves limits via function attributes) but
diverges from the registry the middleware reads and could break on a
future slowapi upgrade.

Centralising the limiter also makes it trivial to point slowapi at a
shared storage backend (e.g. Redis) for true global rate-limiting under
horizontal scale — just change the constructor here and every route picks
it up. Today we run on the in-memory backend, which means the 20/hour
caps below are per-replica × number-of-replicas.
"""
import os
from slowapi import Limiter
from slowapi.util import get_remote_address

# Optional: REDIS_URL env switches to a Redis-backed limiter so the cap is
# truly global across replicas. Falls back to in-memory if unset.
_storage_uri = os.environ.get("RATE_LIMIT_STORAGE_URI")

limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["120/minute"],
    storage_uri=_storage_uri,  # None → memory backend
)
