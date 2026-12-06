"""Run from the project folder: python export_contracts.py."""
import json
from pathlib import Path
from app.main import app
from app.models import Telemetry
from app.contracts import AlgorithmOutput, SensorSnapshot

def main():
    root = Path(__file__).resolve().parent
    schemas = root / "schemas"
    schemas.mkdir(exist_ok=True)
    for name, model in [("esp32-telemetry", Telemetry), ("sensor-snapshot", SensorSnapshot), ("algorithm-output", AlgorithmOutput)]:
        schema = model.model_json_schema()
        schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
        (schemas / (name+".schema.json")).write_text(json.dumps(schema, indent=2)+"\n", encoding="utf-8")
    (root / "openapi.json").write_text(json.dumps(app.openapi(), indent=2)+"\n", encoding="utf-8")
    print("Exported OpenAPI and three JSON schemas.")

if __name__ == "__main__":
    main()
