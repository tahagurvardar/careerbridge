import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_ASSERTION_STATUSES = new Set([
  "passed",
  "failed",
  "pending",
  "skipped",
  "todo",
]);

const REQUIRED_NUMERIC_FIELDS = [
  "numTotalTestSuites",
  "numPassedTestSuites",
  "numFailedTestSuites",
  "numPendingTestSuites",
  "numTotalTests",
  "numPassedTests",
  "numFailedTests",
  "numPendingTests",
  "numTodoTests",
];

export function findIntegrationTests(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...findIntegrationTests(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".integration.test.ts")) {
      files.push(path.resolve(fullPath));
    }
  }
  return files;
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function displayPath(cwd, value) {
  return path.relative(cwd, path.resolve(cwd, value));
}

export function validateIntegrationReport(report, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const expectedFiles = (
    options.expectedFiles ?? findIntegrationTests(path.join(cwd, "tests"))
  ).map((file) => path.resolve(cwd, file));
  const expectedSet = new Set(expectedFiles);
  const errors = [];

  if (expectedFiles.length === 0) {
    errors.push("No *.integration.test.ts files were discovered.");
  }

  if (!isRecord(report)) {
    errors.push("Integration report must be a JSON object.");
    return errors;
  }

  if (report.success !== true) {
    errors.push(
      `Vitest report did not mark the run as successful (success=${JSON.stringify(report.success)}).`,
    );
  }

  for (const field of REQUIRED_NUMERIC_FIELDS) {
    if (!isNonNegativeInteger(report[field])) {
      errors.push(
        `Report field "${field}" must be a non-negative integer (received ${JSON.stringify(report[field])}).`,
      );
    }
  }
  const numericFieldsValid = REQUIRED_NUMERIC_FIELDS.every((field) =>
    isNonNegativeInteger(report[field]),
  );

  if (numericFieldsValid) {
    if (report.numTotalTestSuites === 0) {
      errors.push("The integration report contains zero test suites.");
    }
    if (
      report.numPassedTestSuites +
        report.numFailedTestSuites +
        report.numPendingTestSuites !==
      report.numTotalTestSuites
    ) {
      errors.push(
        `Inconsistent suite counts: passed=${report.numPassedTestSuites}, failed=${report.numFailedTestSuites}, pending=${report.numPendingTestSuites}, total=${report.numTotalTestSuites}.`,
      );
    }
    if (report.numFailedTestSuites > 0) {
      errors.push(
        `Integration test suites failed: failedSuites=${report.numFailedTestSuites}.`,
      );
    }
    if (report.numPendingTestSuites > 0) {
      errors.push(
        `Integration test suites were pending/skipped: pendingSuites=${report.numPendingTestSuites}.`,
      );
    }
    if (report.numTotalTests === 0) {
      errors.push("The integration suite reported zero tests.");
    }
    if (
      report.numPassedTests +
        report.numFailedTests +
        report.numPendingTests +
        report.numTodoTests !==
      report.numTotalTests
    ) {
      errors.push(
        `Inconsistent test counts: passed=${report.numPassedTests}, failed=${report.numFailedTests}, pending=${report.numPendingTests}, todo=${report.numTodoTests}, total=${report.numTotalTests}.`,
      );
    }
    if (report.numFailedTests > 0) {
      errors.push(
        `Integration tests failed: failedTests=${report.numFailedTests}.`,
      );
    }
    if (report.numPendingTests > 0) {
      errors.push(
        `Integration tests were skipped/pending: pendingTests=${report.numPendingTests}.`,
      );
    }
    if (report.numTodoTests > 0) {
      errors.push(
        `Integration tests were todo: todoTests=${report.numTodoTests}.`,
      );
    }
  }

  if (!Array.isArray(report.testResults)) {
    errors.push('Report field "testResults" must be an array.');
    return errors;
  }
  if (report.testResults.length === 0) {
    errors.push('Report field "testResults" is empty.');
  }

  const reportedFiles = new Map();
  let passedAssertions = 0;
  let failedAssertions = 0;
  let pendingAssertions = 0;
  let todoAssertions = 0;
  let totalAssertions = 0;

  for (const [index, result] of report.testResults.entries()) {
    if (!isRecord(result)) {
      errors.push(`testResults[${index}] must be an object.`);
      continue;
    }

    const hasName =
      typeof result.name === "string" && result.name.trim() !== "";
    if (!hasName) {
      errors.push(`testResults[${index}].name must be a non-empty string.`);
    }
    const fileLabel = hasName
      ? displayPath(cwd, result.name)
      : `testResults[${index}]`;

    if (hasName) {
      const resolved = path.resolve(cwd, result.name);
      if (reportedFiles.has(resolved)) {
        errors.push(
          `Integration test file was reported more than once: ${displayPath(cwd, resolved)}`,
        );
      } else {
        reportedFiles.set(resolved, index);
      }
      if (!expectedSet.has(resolved)) {
        errors.push(
          `Unexpected file was included in the integration report: ${displayPath(cwd, resolved)}`,
        );
      }
    }

    if (result.status !== "passed") {
      errors.push(
        `Integration test file did not pass: ${fileLabel} (status=${JSON.stringify(result.status)}).`,
      );
    }

    if (!Array.isArray(result.assertionResults)) {
      errors.push(`testResults[${index}].assertionResults must be an array.`);
      continue;
    }
    if (result.assertionResults.length === 0) {
      errors.push(`Integration test file reported zero tests: ${fileLabel}.`);
    }

    for (const [
      assertionIndex,
      assertion,
    ] of result.assertionResults.entries()) {
      if (!isRecord(assertion)) {
        errors.push(
          `${fileLabel}: assertionResults[${assertionIndex}] must be an object.`,
        );
        continue;
      }
      const hasFullName =
        typeof assertion.fullName === "string" &&
        assertion.fullName.trim() !== "";
      if (!hasFullName) {
        errors.push(
          `${fileLabel}: assertionResults[${assertionIndex}] is missing a non-empty fullName.`,
        );
      }
      const label = hasFullName
        ? assertion.fullName
        : `assertionResults[${assertionIndex}]`;

      if (
        typeof assertion.status !== "string" ||
        !ALLOWED_ASSERTION_STATUSES.has(assertion.status)
      ) {
        errors.push(
          `${fileLabel} :: ${label} has unknown status ${JSON.stringify(assertion.status)}.`,
        );
        continue;
      }

      totalAssertions += 1;
      switch (assertion.status) {
        case "passed":
          passedAssertions += 1;
          break;
        case "failed":
          failedAssertions += 1;
          errors.push(`${fileLabel} :: ${label} (failed)`);
          break;
        case "pending":
        case "skipped":
          pendingAssertions += 1;
          errors.push(`${fileLabel} :: ${label} (${assertion.status})`);
          break;
        case "todo":
          todoAssertions += 1;
          errors.push(`${fileLabel} :: ${label} (todo)`);
          break;
      }
    }
  }

  for (const file of expectedFiles) {
    if (!reportedFiles.has(file)) {
      errors.push(
        `Integration test file did not execute: ${displayPath(cwd, file)}`,
      );
    }
  }

  if (report.testResults.length !== expectedFiles.length) {
    errors.push(
      `Expected ${expectedFiles.length} integration test files, but Vitest reported ${report.testResults.length}.`,
    );
  }

  if (numericFieldsValid) {
    if (report.numTotalTests !== totalAssertions) {
      errors.push(
        `Report numTotalTests (${report.numTotalTests}) does not match the ${totalAssertions} assertion result(s) in testResults.`,
      );
    }
    if (report.numPassedTests !== passedAssertions) {
      errors.push(
        `Report numPassedTests (${report.numPassedTests}) does not match the ${passedAssertions} passed assertion result(s) in testResults.`,
      );
    }
    if (report.numFailedTests !== failedAssertions) {
      errors.push(
        `Report numFailedTests (${report.numFailedTests}) does not match the ${failedAssertions} failed assertion result(s) in testResults.`,
      );
    }
    if (report.numPendingTests !== pendingAssertions) {
      errors.push(
        `Report numPendingTests (${report.numPendingTests}) does not match the ${pendingAssertions} pending/skipped assertion result(s) in testResults.`,
      );
    }
    if (report.numTodoTests !== todoAssertions) {
      errors.push(
        `Report numTodoTests (${report.numTodoTests}) does not match the ${todoAssertions} todo assertion result(s) in testResults.`,
      );
    }
  }

  return errors;
}

export function loadIntegrationReport(reportPath) {
  let raw;
  try {
    raw = readFileSync(reportPath, "utf8");
  } catch (error) {
    return {
      report: undefined,
      errors: [
        `Unable to read integration report "${reportPath}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
  try {
    return { report: JSON.parse(raw), errors: [] };
  } catch (error) {
    return {
      report: undefined,
      errors: [
        `Integration report "${reportPath}" is not valid JSON: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
}

export function validateIntegrationReportFile(reportPath, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  let expectedFiles;
  try {
    expectedFiles = (
      options.expectedFiles ?? findIntegrationTests(path.join(cwd, "tests"))
    ).map((file) => path.resolve(cwd, file));
  } catch (error) {
    return {
      errors: [
        `Unable to discover integration test files: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
      summary: undefined,
    };
  }

  const loaded = loadIntegrationReport(reportPath);
  if (loaded.errors.length > 0) {
    return { errors: loaded.errors, summary: undefined };
  }

  const errors = validateIntegrationReport(loaded.report, {
    ...options,
    cwd,
    expectedFiles,
  });
  if (errors.length > 0) {
    return { errors, summary: undefined };
  }

  return {
    errors: [],
    summary: {
      expectedFiles: expectedFiles.length,
      passedTests: loaded.report.numPassedTests,
    },
  };
}

const isCliEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  const reportPath = process.argv[2];
  if (!reportPath) {
    console.error(
      "Usage: node scripts/assert-integration-results.mjs <vitest-json-report>",
    );
    process.exitCode = 1;
  } else {
    const { errors, summary } = validateIntegrationReportFile(reportPath);
    if (errors.length > 0) {
      for (const error of errors) {
        console.error(`::error::${error}`);
      }
      process.exitCode = 1;
    } else {
      console.log(
        `Integration suite verified: ${summary.expectedFiles} files, ${summary.passedTests} passed tests, 0 skipped.`,
      );
    }
  }
}
