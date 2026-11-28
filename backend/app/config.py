from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "VINAA API"
    environment: str = "development"
    frontend_origins: str = "http://localhost:5173"
    max_upload_mb: int = 20
    ocr_max_pages: int = 50
    ocr_language: str = "eng"
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    ai_enabled: bool = False
    ai_provider_order: str = "cloudflare,groq"
    ai_allow_billed_providers: bool = False
    cloudflare_account_id: str = ""
    cloudflare_api_token: str = ""
    cloudflare_model: str = "@cf/openai/gpt-oss-20b"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-20b"

    model_config = SettingsConfigDict(env_file=".env", env_prefix="VINAA_", extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]


settings = Settings()
