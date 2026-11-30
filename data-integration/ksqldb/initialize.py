"""Apply the stream definitions and retire the original fixed-range alert query."""

import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def execute(statement, properties):
    body = json.dumps({"ksql": statement, "streamsProperties": properties}).encode()
    request = Request("http://ksqldb:8088/ksql", body, {"Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=120) as response:
            return json.load(response)
    except HTTPError as error:
        raise RuntimeError(error.read().decode()) from error


def main():
    properties = {}
    for statement in Path(__file__).with_name("01-init.sql").read_text().split(";"):
        statement = statement.strip()
        if not statement:
            continue
        if statement.startswith("SET "):
            key, value = statement[4:].split("=", 1)
            properties[key.strip().strip("'")] = value.strip().strip("'")
            continue
        execute(statement + ";", properties)
    queries = execute("SHOW QUERIES;", {})[0]["queries"]
    if not any("ENVIRONMENT_RANGE_ALERTS" in query["sinks"] for query in queries):
        raise RuntimeError("Range-aware alert query was not created")
    for query in queries:
        if query["sinks"] == ["ENVIRONMENT_ALERTS"]:
            execute(f"TERMINATE {query['id']};", {})


if __name__ == "__main__":
    main()
