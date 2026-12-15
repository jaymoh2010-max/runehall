#!/usr/bin/env node
/**
 * Apply the recommended GitLab project settings for the release flow.
 *
 * Usage:
 *   GITLAB_TOKEN=<token with api scope> npm run gitlab:configure
 *   GITLAB_TOKEN=... npm run gitlab:configure -- --dry-run
 *
 * The token needs Maintainer or Owner access to the project. This script only
 * changes project settings and protected branches/tags; it never deploys.
 */
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const projectIndex = args.indexOf("--project");
const project =
  projectIndex >= 0 ? args[projectIndex + 1] : process.env.GITLAB_PROJECT || "jaymoh2010/runehall";
const baseUrl = (process.env.GITLAB_URL || "https://gitlab.com").replace(/\/+$/, "");
const token = process.env.GITLAB_TOKEN || "";
const encodedProject = encodeURIComponent(project);

const projectSettings = {
  only_allow_merge_if_pipeline_succeeds: true,
  only_allow_merge_if_all_discussions_are_resolved: true,
  remove_source_branch_after_merge: true,
  merge_method: "merge",
  squash_option: "default_off",
};

const branches = [
  {
    name: "master",
    description: "Promotion branch: no direct pushes; merge requests only.",
    push_access_level: 0,
    merge_access_level: 40,
  },
  {
    name: "dev",
    description: "Integration branch: maintainers may push; force-push disabled.",
    push_access_level: 40,
    merge_access_level: 40,
  },
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function request(method, path, body, headers) {
  const response = await fetch(`${baseUrl}/api/v4${path}`, {
    method,
    headers: {
      ...headers,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    const message = payload?.message ?? payload?.error ?? text;
    const error = new Error(`${method} ${path} failed (${response.status}): ${message}`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function api(method, path, body) {
  try {
    return await request(method, path, body, { "PRIVATE-TOKEN": token });
  } catch (error) {
    // Git Credential Manager commonly supplies an OAuth token, which uses
    // Bearer auth instead of PRIVATE-TOKEN. Retry once on 401 only.
    if (error.status === 401) {
      return request(method, path, body, { Authorization: `Bearer ${token}` });
    }
    throw error;
  }
}

if (!token && !dryRun) {
  fail(
    "GITLAB_TOKEN is required. Create a project access token with the api scope and Maintainer access,\n" +
      "then run: GITLAB_TOKEN=<token> npm run gitlab:configure\n" +
      "Use --dry-run to preview the changes without a token."
  );
}

if (dryRun) {
  console.log("GitLab configuration dry run");
  console.log(`  project: ${project}`);
  console.log(`  base:    ${baseUrl}`);
  console.log("  project settings:");
  for (const [key, value] of Object.entries(projectSettings)) {
    console.log(`    ${key} = ${value}`);
  }
  for (const branch of branches) {
    console.log(
      `  protect ${branch.name}: push=${branch.push_access_level}, merge=${branch.merge_access_level}, force=false`
    );
  }
  console.log("  protect tag v*: create=40");
  process.exit(0);
}

const projectInfo = await api("GET", `/projects/${encodedProject}`);
const projectId = projectInfo.id;
console.log(`Project: ${projectInfo.path_with_namespace} (id ${projectId})`);

try {
  await api("PUT", `/projects/${projectId}`, {
    only_allow_merge_if_pipeline_succeeds: true,
    remove_source_branch_after_merge: true,
    merge_method: "merge",
  });
  console.log("  ✓ merge pipeline gate and source-branch cleanup enabled");
} catch (error) {
  console.warn(`  ! core merge settings: ${error.message}`);
}

try {
  await api("PUT", `/projects/${projectId}`, {
    only_allow_merge_if_all_discussions_are_resolved: true,
  });
  console.log("  ✓ unresolved discussions block merge");
} catch (error) {
  console.warn(
    `  ! discussion gate unavailable on this plan/project: ${error.message}. Set it manually if available.`
  );
}

try {
  await api("PUT", `/projects/${projectId}`, { squash_option: "default_off" });
  console.log("  ✓ squash defaults to off");
} catch (error) {
  console.warn(`  ! squash default: ${error.message}`);
}

for (const branch of branches) {
  const body = {
    name: branch.name,
    push_access_level: branch.push_access_level,
    merge_access_level: branch.merge_access_level,
    unprotect_access_level: 40,
    allow_force_push: false,
  };
  try {
    await api(
      "GET",
      `/projects/${projectId}/protected_branches/${encodeURIComponent(branch.name)}`
    );
    await api(
      "PATCH",
      `/projects/${projectId}/protected_branches/${encodeURIComponent(branch.name)}`,
      body
    );
    console.log(`  ✓ updated protected branch ${branch.name}`);
  } catch (error) {
    if (error.status === 404) {
      try {
        await api("POST", `/projects/${projectId}/protected_branches`, body);
        console.log(`  ✓ protected branch ${branch.name}`);
      } catch (postError) {
        if (postError.status === 409) console.log(`  ✓ branch ${branch.name} is already protected`);
        else console.warn(`  ! ${branch.name}: ${postError.message}`);
      }
    } else {
      console.warn(`  ! ${branch.name}: ${error.message}`);
    }
  }
}

try {
  await api("GET", `/projects/${projectId}/protected_tags/${encodeURIComponent("v*")}`);
  await api("PATCH", `/projects/${projectId}/protected_tags/${encodeURIComponent("v*")}`, {
    name: "v*",
    create_access_level: 40,
  });
  console.log("  ✓ updated protected tag v*");
} catch (error) {
  if (error.status === 404) {
    try {
      await api("POST", `/projects/${projectId}/protected_tags`, {
        name: "v*",
        create_access_level: 40,
      });
      console.log("  ✓ protected tag v*");
    } catch (postError) {
      if (postError.status === 409) console.log("  ✓ tag v* is already protected");
      else console.warn(`  ! tag protection: ${postError.message}`);
    }
  } else {
    console.warn(`  ! tag protection: ${error.message}`);
  }
}

console.log("\nGitLab release settings applied.");
console.log(
  "Next: confirm the project uses merge requests for dev -> master and tag releases as v*."
);
