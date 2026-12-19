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
        yield c
