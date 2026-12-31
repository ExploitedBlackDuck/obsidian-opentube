import { it } from "node:test";
import assert from "node:assert/strict";
import { validVersion } from "../scripts/release-version.mjs";

it("accepts stable, beta and maintenance beta versions only",()=>{
  for(const version of ["2.5.0","2.5.0-beta.10","2.5.0-beta.10.3"]) assert.ok(validVersion(version));
  for(const version of ["2.5.0-beta.0","2.5.0-beta.10.0","2.5.0-beta.10.3.1","2.5.0-dev"]) assert.ok(!validVersion(version));
});
