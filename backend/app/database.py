from functools import lru_cache

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from app.config import get_settings


def create_database_engine() -> Engine:
    """Create a PostgreSQL engine without defining product-specific tables."""

    return create_engine(get_settings().database_url, pool_pre_ping=True, hide_parameters=True)


get_database_engine = lru_cache(maxsize=1)(create_database_engine)


def check_database_connection(engine: Engine | None = None) -> bool:
    """Return True when PostgreSQL accepts a simple connection check."""

    db_engine = engine or create_database_engine()
    with db_engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return True
