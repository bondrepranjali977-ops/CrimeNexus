"""Standalone script to initialize schema and seed synthetic CrimeNexus demonstration data."""
from app.core.database import Base, SessionLocal, engine
import app.models  # noqa: F401
from app.services.seed import seed_demo_data


def main() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_data(db)
        print("CrimeNexus synthetic demonstration database seeded successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
