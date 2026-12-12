"""Test precise manifest/resource binding and reject false positives."""
import unittest
from android_preview_metadata import runtime_metadata

MANIFEST='''E: application (line=2)
  E: meta-data (line=5)
    A: android:name(0x01010003)="expo.modules.updates.EXPO_RUNTIME_VERSION" (Raw: "expo.modules.updates.EXPO_RUNTIME_VERSION")
    A: android:value(0x01010024)=@0x7f120012
  E: meta-data (line=6)
    A: android:name(0x01010003)="unrelated"
    A: android:value(0x01010024)="1.1.0"
'''
RESOURCES='''  resource 0x7f120012 com.leaguekick.app:string/expo_runtime_version: t=0x03 d=0x00000100 (s=0x0008 r=0x00)
    (string8) "1.1.0"
  resource 0x7f120013 com.leaguekick.app:string/unrelated: t=0x03 d=0x00000101
    (string8) "1.1.0"
'''
class Metadata(unittest.TestCase):
    def test_reference(self): self.assertEqual(runtime_metadata(MANIFEST,RESOURCES),"1.1.0")
    def test_literal(self): self.assertEqual(runtime_metadata(MANIFEST.replace("@0x7f120012",'"1.1.0"'),""),"1.1.0")
    def test_wrong_version(self):
        with self.assertRaises(AssertionError): runtime_metadata(MANIFEST,RESOURCES.replace('(string8) "1.1.0"','(string8) "1.0.0"',1))
    def test_wrong_id(self):
        with self.assertRaises(AssertionError): runtime_metadata(MANIFEST.replace("@0x7f120012","@0x7f120013"),RESOURCES)
    def test_missing_value(self):
        with self.assertRaises(AssertionError): runtime_metadata(MANIFEST,RESOURCES.replace('    (string8) "1.1.0"\n','',1))
    def test_missing_metadata(self):
        with self.assertRaises(AssertionError): runtime_metadata(MANIFEST.replace("EXPO_RUNTIME_VERSION","OTHER"),RESOURCES)
if __name__=="__main__": unittest.main()
