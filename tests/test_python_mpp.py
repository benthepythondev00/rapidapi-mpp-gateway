import json
import sys
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "python"))

import rapidapi_mpp_gateway as mpp  # noqa: E402


class TestPythonRapidApiMppGateway(unittest.TestCase):
    def test_catalog_and_manifests_are_valid(self) -> None:
        catalog = mpp.load_catalog()
        self.assertEqual(catalog["publisher"], "benthepythondev0")
        self.assertEqual(catalog["publisherUrl"], "https://rapidapi.com/user/benthepythondev0")
        self.assertEqual(len(catalog["apis"]), 12)
        for api in catalog["apis"]:
            self.assertTrue(api["hubUrl"].startswith("https://rapidapi.com/benthepythondev0/api/"))
            self.assertTrue(api["apiHost"].endswith(".p.rapidapi.com"))
            self.assertTrue(api["apiId"].startswith("api_"))

        for rel in ("package.json", "server.json", "glama.json", "schema.jsonld"):
            data = json.loads((REPO_ROOT / rel).read_text(encoding="utf-8"))
            self.assertIsInstance(data, dict)

        schema = json.loads((REPO_ROOT / "schema.jsonld").read_text(encoding="utf-8"))
        self.assertEqual(schema["@context"], "https://schema.org")
        types = {node["@type"] for node in schema["@graph"]}
        self.assertIn("SoftwareSourceCode", types)
        self.assertIn("WebAPI", types)

    def test_www_authenticate_roundtrip(self) -> None:
        catalog = mpp.load_catalog()
        api_entry = catalog["apis"][0]
        ch_tempo = mpp.build_challenge(api_entry, method="tempo", secret_key="py-test-key")
        ch_stripe = mpp.build_challenge(api_entry, method="stripe", secret_key="py-test-key")
        header = mpp.format_www_authenticate([ch_tempo, ch_stripe])
        parsed = mpp.parse_www_authenticate(header)
        self.assertEqual(len(parsed), 2)
        self.assertEqual([p["method"] for p in parsed], ["tempo", "stripe"])
        self.assertEqual(parsed[0]["requestDecoded"]["apiHost"], api_entry["apiHost"])
        self.assertEqual(parsed[1]["requestDecoded"]["currency"], "usd")


if __name__ == "__main__":
    unittest.main()
