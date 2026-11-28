from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "VINAA API"
    environment: str = "development"
    frontend_origins: str = "http://localhost:5173"
    max_upload_mb: int = 20

    model_config = SettingsConfigDict(env_file=".env", env_prefix="VINAA_", extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]


settings = Settings()
