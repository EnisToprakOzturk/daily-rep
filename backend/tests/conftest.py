import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def settings(tmp_path):
    return Settings(home=tmp_path)


@pytest.fixture
def client(settings):
    # Context manager so the startup hook (logging + migrations) runs.
    with TestClient(create_app(settings)) as c:
        # A paired phone: the startup hook has just written the token.
        c.headers["Authorization"] = f"Bearer {settings.token_path.read_text().strip()}"
        yield c
