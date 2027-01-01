// Rehearsal Online Homework Backend — Cloudflare Worker Router & Scheduled Cron.
// Zero external dependencies; pure Cloudflare Workers ESM (D1 + R2).

import { corsHeaders, errResponse, getBearerToken, isDevMode, jsonResponse } from './util.js';
import {
  handleOAuthHandoffComplete,
  handleOAuthHandoffPoll,
  handleOAuthHandoffStart,
  handleStudentCodeLogin,
  handleStudentGoogleLogin,
  handleStudentLinkGoogle,
  handleStudentLogout,
  handleStudentMe,
  handleTeacherEmailStart,
  handleTeacherEmailVerify,
  handleTeacherGoogleAuth,
  handleTeacherLogout,
  handleTeacherLogoutAll,
  handleTeacherMe,
  requireStudent,
  requireTeacher,
} from './auth.js';
import {
  getServerCapabilities,
  handleAdminPoGrant,
  handleBillingCheckout,
  handleBillingPortal,
  handleBillingRefresh,
  handleStripeWebhook,
  handleRedeemBeta,
} from './billing.js';
import { handleScanAccess, handleScanUsed } from './scan-usage.js';
import { handleVisit } from './visits.js';
import { handleSetMark } from './marks.js';
import { handleReorderStudents } from './student-order.js';
import {
  handleAddStudents,
  handleCreateClass,
  handleDeleteClass,
  handleDeleteStudent,
  handleExportStudentData,
  handleListClasses,
  handleReorderClasses,
  handleListStudents,
  handleListStudentCodes,
  handleOpenTestStudent,
  handleRegenerateClassCodes,
  handleRegenerateStudentCode,
  handleRevokeClassSessions,
  handleRevokeStudentSessions,
  handleUpdateClass,
  handleUpdateStudent,
} from './classes.js';
import {
  handleCreateAssignment,
  handleCreateAssignmentPreview,
  handleDeleteAssignment,
  handleDownloadAssignmentScore,
  handleDownloadPreviewScore,
  handleGetAssignment,
  handleGetPreviewAssignment,
  handleListClassAssignments,
  handleStudentGetAssignment,
  handleStudentListAssignments,
  handleUpdateAssignment,
  handleUploadAssignmentScore,
} from './assignments.js';
import {
  handleDeletePracticeTrack,
  handleDownloadPracticeTrackScore,
  handleListClassPracticeTracks,
  handleStudentListPracticeTracks,
  handleUpdatePracticeTrack,
  handleUploadPracticeTrack,
} from './practice.js';
import {
  handleCopyWorksheet,
  handleCreateWorksheet,
  handleDeleteWorksheet,
  handleDeleteWorksheetStudentSubmissions,
  handleDeleteWorksheetSubmission,
  handleGetWorksheet,
  handleListClassWorksheets,
  handleStudentGetWorksheet,
  handleStudentListWorksheets,
  handleStudentSubmitWorksheet,
  handleUpdateWorksheet,
  handleWorksheetResults,
  handleWorksheetResultsCsv,
  handleWorksheetStudent,
} from './worksheets.js';
import { handleGetWsLibrary, handlePutWsLibrary } from './ws-library.js';
import { handleCreateShare, handleListShares, handleGetShare, handleStopShare } from './ws-share.js';
import {
  handleDeleteAssignmentStudentSubmissions,
  handleDeleteSubmission,
  handleDeleteSubmissionAudio,
  handleExportGradebookCsv,
  handleGetGradebook,
  handleGradeSubmission,
  handleListAssignmentSubmissions,
  handleLogPracticeGoalProgress,
  handleStartAttempt,
  handleStreamSubmissionAudio,
  handleSubmitAttempt,
  handleUnsubmitSubmission,
} from './submissions.js';
import { runDailyCleanup } from './cron.js';
import { handleGuestJoin, handleGuestMe, isGuestToken, requireGuest } from './guest.js';
import {
  handleDecideDevice, handleGoogleClaim, handleListDevices, handleRosterClaim, handleRosterList, handleSetJoinMode,
} from './roster-join.js';
import { handleGetTeacherData, handlePutTeacherData, handleStartTrial } from './teacherdata.js';
import { handleDeleteTeacherAccount } from './account.js';
import { handleClassActivity, handleStudentActivityPing } from './activity.js';
import { handleGetProgress, handlePutProgress } from './progress.js';
import { routeBoardAndClassroom } from './classroom.js';

function decodeSeg(seg) {
  try { return decodeURIComponent(seg); } catch { return seg; }
}

async function withTeacher(request, env, fn) {
  const auth = await requireTeacher(request, env);
  if (auth.error) return auth.error;
  return fn(auth);
}

async function withStudent(request, env, fn) {
  const auth = await requireStudent(request, env);
  if (auth.error) return auth.error;
  return fn(auth);
}

function handleHealth(request, env) {
  const { googleSignInEnabled, billingEnabled } = getServerCapabilities(env);
  return jsonResponse({
    ok: true,
    service: 'rehearsal-hw',
    devMode: isDevMode(env),
    googleSignInEnabled,
    // the Web client ID is public (Google shows it to every browser); sending it here means it's set in one place
    googleClientId: googleSignInEnabled ? String(env.GOOGLE_CLIENT_ID).trim() : '',
    billingEnabled,
  }, 200, request, env);
}

function handlePrivacyRedirect(request, env) {
  const target = String(env?.PRIVACY_URL || 'https://loganshippee.github.io/rehearsal/privacy.html').trim();
  return new Response(null, {
    status: 302,
    headers: {
      ...corsHeaders(request, env),
      Location: target,
      'Cache-Control': 'no-store',
    },
  });
}

async function handleStudentOrGuestPracticeTracks(request, env) {
  // Class Code guests may list practice tracks too (their class comes from the signed guest token).
  if (isGuestToken(getBearerToken(request))) {
    const g = await requireGuest(request, env);
    if (g.error) return g.error;
    return handleStudentListPracticeTracks(request, env, { student: { class_id: g.guest.class_id } });
  }
  return withStudent(request, env, auth => handleStudentListPracticeTracks(request, env, auth));
}

async function handleStudentOrGuestActivity(request, env) {
  if (isGuestToken(getBearerToken(request))) {
    const g = await requireGuest(request, env);
    if (g.error) return g.error;
    return handleStudentActivityPing(request, env, { isGuest: true, classId: g.guest.class_id, studentId: null });
  }
  return withStudent(request, env, auth => handleStudentActivityPing(request, env, {
    isGuest: false,
    classId: auth.student.class_id,
    studentId: auth.student.student_id,
  }));
}

function dispatch(role, handler, request, env, params = []) {
  if (role === 'teacher') return withTeacher(request, env, auth => handler(request, env, auth, ...params));
  if (role === 'student') return withStudent(request, env, auth => handler(request, env, auth, ...params));
  return handler(request, env, ...params);
}

// Exact-path routes: 'METHOD /path' -> [authRole ('public' | 'teacher' | 'student'), handler]
const STATIC_ROUTES = new Map([
  // Health, visits & privacy
  ['GET /api/health', ['public', handleHealth]],
  ['POST /api/visit', ['public', handleVisit]],
  ['GET /privacy', ['public', handlePrivacyRedirect]],

  // Teacher auth, backup & account
  ['POST /api/auth/teacher/email/start', ['public', handleTeacherEmailStart]],
  ['POST /api/auth/teacher/email/verify', ['public', handleTeacherEmailVerify]],
  ['POST /api/auth/teacher/google', ['public', handleTeacherGoogleAuth]],
  ['POST /api/auth/teacher/oauth/start', ['public', handleOAuthHandoffStart]],
  ['POST /api/auth/teacher/oauth/complete', ['public', handleOAuthHandoffComplete]],
  ['POST /api/auth/teacher/oauth/poll', ['public', handleOAuthHandoffPoll]],
  ['GET /api/auth/teacher/me', ['teacher', handleTeacherMe]],
  ['POST /api/auth/teacher/logout', ['teacher', handleTeacherLogout]],
  ['POST /api/auth/teacher/logout-all', ['teacher', handleTeacherLogoutAll]],
  ['GET /api/teacher/data', ['teacher', handleGetTeacherData]],
  ['PUT /api/teacher/data', ['teacher', handlePutTeacherData]],
  ['DELETE /api/teacher/account', ['teacher', handleDeleteTeacherAccount]],
  ['POST /api/teacher/start-trial', ['teacher', handleStartTrial]],

  // Student, guest & roster-pick auth
  ['POST /api/auth/student/code', ['public', handleStudentCodeLogin]],
  ['POST /api/auth/student/google', ['public', handleStudentGoogleLogin]],
  ['POST /api/auth/student/link-google', ['student', handleStudentLinkGoogle]],
  ['GET /api/auth/student/me', ['student', handleStudentMe]],
  ['POST /api/auth/student/logout', ['student', handleStudentLogout]],
  ['POST /api/auth/guest/join', ['public', handleGuestJoin]],
  ['GET /api/auth/guest/me', ['public', handleGuestMe]],
  ['POST /api/auth/student/roster/list', ['public', handleRosterList]],
  ['POST /api/auth/student/roster/claim', ['public', handleRosterClaim]],
  ['POST /api/auth/student/google/claim', ['public', handleGoogleClaim]],

  // Billing & admin PO grants
  ['POST /api/billing/checkout', ['teacher', (req, env, auth) => handleBillingCheckout(req, env, auth.teacher)]],
  ['POST /api/billing/portal', ['teacher', (req, env, auth) => handleBillingPortal(req, env, auth.teacher)]],
  ['POST /api/billing/refresh', ['teacher', (req, env, auth) => handleBillingRefresh(req, env, auth.teacher)]],
  ['GET /api/scan/access', ['teacher', handleScanAccess]],
  ['POST /api/scan/used', ['teacher', handleScanUsed]],
  ['POST /api/billing/webhook', ['public', handleStripeWebhook]],
  ['POST /api/teacher/redeem-beta', ['teacher', handleRedeemBeta]],
  ['POST /api/admin/po-grant', ['public', handleAdminPoGrant]],

  // Classes & worksheet library/shares
  ['GET /api/classes', ['teacher', handleListClasses]],
  ['POST /api/classes', ['teacher', handleCreateClass]],
  ['PUT /api/classes/order', ['teacher', handleReorderClasses]],
  ['POST /api/teacher/worksheet-shares', ['teacher', handleCreateShare]],
  ['GET /api/teacher/worksheet-shares', ['teacher', handleListShares]],
  ['GET /api/teacher/worksheet-library', ['teacher', handleGetWsLibrary]],
  ['PUT /api/teacher/worksheet-library', ['teacher', handlePutWsLibrary]],

  // Stateless teacher preview sandbox & student lists
  ['GET /api/preview/assignment', ['public', handleGetPreviewAssignment]],
  ['GET /api/preview/score', ['public', handleDownloadPreviewScore]],
  ['GET /api/student/practice-tracks', ['public', handleStudentOrGuestPracticeTracks]],
  ['GET /api/student/worksheets', ['student', handleStudentListWorksheets]],
  ['POST /api/student/activity', ['public', handleStudentOrGuestActivity]],
  ['GET /api/student/assignments', ['student', handleStudentListAssignments]],
]);

// Parameterized routes (checked in order; specific sub-paths come before /:id wildcards):
// [method(s), regex, authRole, handler] — captured groups are decodeSeg'd and passed as trailing args.
const PATTERN_ROUTES = [
  // Roster-pick device approvals & join mode
  ['GET', /^\/api\/classes\/([^/]+)\/devices$/, 'teacher', handleListDevices],
  ['POST', /^\/api\/classes\/([^/]+)\/devices$/, 'teacher', handleDecideDevice],
  ['PUT', /^\/api\/classes\/([^/]+)\/join-mode$/, 'teacher', handleSetJoinMode],

  // Classes & students
  ['PATCH', /^\/api\/classes\/([^/]+)$/, 'teacher', handleUpdateClass],
  ['DELETE', /^\/api\/classes\/([^/]+)$/, 'teacher', handleDeleteClass],
  ['GET', /^\/api\/classes\/([^/]+)\/students$/, 'teacher', handleListStudents],
  ['POST', /^\/api\/classes\/([^/]+)\/students$/, 'teacher', handleAddStudents],
  ['PUT', /^\/api\/classes\/([^/]+)\/students\/order$/, 'teacher', handleReorderStudents],
  ['GET', /^\/api\/classes\/([^/]+)\/students\/codes$/, 'teacher', handleListStudentCodes],
  ['POST', /^\/api\/classes\/([^/]+)\/test-student\/open$/, 'teacher', handleOpenTestStudent],
  ['POST', /^\/api\/classes\/([^/]+)(?:\/students)?\/regenerate-codes$/, 'teacher', handleRegenerateClassCodes],
  ['POST', /^\/api\/classes\/([^/]+)(?:\/students)?\/revoke-sessions$/, 'teacher', handleRevokeClassSessions],
  ['PATCH', /^\/api\/classes\/([^/]+)\/students\/([^/]+)$/, 'teacher', handleUpdateStudent],
  ['DELETE', /^\/api\/classes\/([^/]+)\/students\/([^/]+)$/, 'teacher', handleDeleteStudent],
  ['POST', /^\/api\/classes\/([^/]+)\/students\/([^/]+)\/regenerate-code$/, 'teacher', handleRegenerateStudentCode],
  ['POST', /^\/api\/classes\/([^/]+)\/students\/([^/]+)\/revoke-sessions$/, 'teacher', handleRevokeStudentSessions],
  ['GET', /^\/api\/classes\/([^/]+)\/students\/([^/]+)\/export$/, 'teacher', handleExportStudentData],

  // Class assignments, practice tracks, worksheets, gradebook & activity
  ['GET', /^\/api\/classes\/([^/]+)\/assignments$/, 'teacher', handleListClassAssignments],
  ['POST', /^\/api\/classes\/([^/]+)\/assignments$/, 'teacher', handleCreateAssignment],
  ['GET', /^\/api\/classes\/([^/]+)\/practice-tracks$/, 'teacher', handleListClassPracticeTracks],
  ['POST', /^\/api\/classes\/([^/]+)\/practice-tracks$/, 'teacher', handleUploadPracticeTrack],
  ['PATCH', /^\/api\/practice-tracks\/([^/]+)$/, 'teacher', handleUpdatePracticeTrack],
  ['DELETE', /^\/api\/practice-tracks\/([^/]+)$/, 'teacher', handleDeletePracticeTrack],
  ['GET', /^\/api\/practice-tracks\/([^/]+)\/score$/, 'public', handleDownloadPracticeTrackScore],
  ['GET', /^\/api\/classes\/([^/]+)\/worksheets$/, 'teacher', handleListClassWorksheets],
  ['POST', /^\/api\/classes\/([^/]+)\/worksheets$/, 'teacher', handleCreateWorksheet],
  ['GET', /^\/api\/worksheets\/([^/]+)$/, 'teacher', handleGetWorksheet],
  ['PATCH', /^\/api\/worksheets\/([^/]+)$/, 'teacher', handleUpdateWorksheet],
  ['DELETE', /^\/api\/worksheets\/([^/]+)$/, 'teacher', handleDeleteWorksheet],
  ['GET', /^\/api\/worksheets\/([^/]+)\/results$/, 'teacher', handleWorksheetResults],
  ['GET', /^\/api\/worksheets\/([^/]+)\/results\.csv$/, 'teacher', handleWorksheetResultsCsv],
  ['GET', /^\/api\/worksheets\/([^/]+)\/students\/([^/]+)$/, 'teacher', handleWorksheetStudent],
  ['DELETE', /^\/api\/worksheets\/([^/]+)\/students\/([^/]+)$/, 'teacher', handleDeleteWorksheetStudentSubmissions],
  ['DELETE', /^\/api\/worksheets\/([^/]+)\/submissions\/([^/]+)$/, 'teacher', handleDeleteWorksheetSubmission],
  ['POST', /^\/api\/worksheets\/([^/]+)\/copy$/, 'teacher', handleCopyWorksheet],
  ['GET', /^\/api\/teacher\/worksheet-shares\/([^/]+)$/, 'teacher', handleGetShare],
  ['DELETE', /^\/api\/teacher\/worksheet-shares\/([^/]+)$/, 'teacher', handleStopShare],
  ['GET', /^\/api\/student\/worksheets\/([^/]+)$/, 'student', handleStudentGetWorksheet],
  ['POST', /^\/api\/student\/worksheets\/([^/]+)$/, 'student', handleStudentSubmitWorksheet],
  ['GET', /^\/api\/classes\/([^/]+)\/gradebook$/, 'teacher', handleGetGradebook],
  ['GET', /^\/api\/classes\/([^/]+)\/gradebook\.csv$/, 'teacher', handleExportGradebookCsv],
  ['PUT', /^\/api\/classes\/([^/]+)\/marks$/, 'teacher', handleSetMark],
  ['GET', /^\/api\/classes\/([^/]+)\/activity$/, 'teacher', handleClassActivity],

  // Teacher assignments & score media
  ['GET', /^\/api\/assignments\/([^/]+)$/, 'teacher', handleGetAssignment],
  ['PATCH', /^\/api\/assignments\/([^/]+)$/, 'teacher', handleUpdateAssignment],
  ['DELETE', /^\/api\/assignments\/([^/]+)$/, 'teacher', handleDeleteAssignment],
  [['PUT', 'POST'], /^\/api\/assignments\/([^/]+)\/score$/, 'teacher', handleUploadAssignmentScore],
  ['GET', /^\/api\/assignments\/([^/]+)\/score$/, 'public', handleDownloadAssignmentScore],
  ['GET', /^\/api\/assignments\/([^/]+)\/submissions$/, 'teacher', handleListAssignmentSubmissions],
  ['POST', /^\/api\/assignments\/([^/]+)\/preview$/, 'teacher', handleCreateAssignmentPreview],
  ['DELETE', /^\/api\/assignments\/([^/]+)\/students\/([^/]+)\/submissions$/, 'teacher', handleDeleteAssignmentStudentSubmissions],

  // Student progress, assignments & attempts
  ['GET', /^\/api\/student\/progress\/([a-z_]+)$/, 'student', handleGetProgress],
  ['PUT', /^\/api\/student\/progress\/([a-z_]+)$/, 'student', handlePutProgress],
  ['GET', /^\/api\/student\/assignments\/([^/]+)$/, 'student', handleStudentGetAssignment],
  ['POST', /^\/api\/student\/assignments\/([^/]+)\/start$/, 'student', handleStartAttempt],
  ['POST', /^\/api\/student\/assignments\/([^/]+)\/submissions$/, 'student', handleSubmitAttempt],
  ['POST', /^\/api\/student\/assignments\/([^/]+)\/practice-progress$/, 'student', handleLogPracticeGoalProgress],

  // Submission audio, unsubmit & teacher grading
  ['GET', /^\/api\/submissions\/([^/]+)\/audio$/, 'public', handleStreamSubmissionAudio],
  ['DELETE', /^\/api\/submissions\/([^/]+)\/audio$/, 'teacher', handleDeleteSubmissionAudio],
  ['POST', /^\/api\/submissions\/([^/]+)\/unsubmit$/, 'student', handleUnsubmitSubmission],
  ['PATCH', /^\/api\/submissions\/([^/]+)$/, 'teacher', handleGradeSubmission],
  ['DELETE', /^\/api\/submissions\/([^/]+)$/, 'teacher', handleDeleteSubmission],
];

async function route(request, env) {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  // Normalize trailing slash (except root '/')
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }

  const exact = STATIC_ROUTES.get(`${method} ${path}`);
  if (exact) return dispatch(exact[0], exact[1], request, env);

  // Weekly leaderboards, class points bank and classroom (leaderboard.js, classroom.js)
  const boardRes = routeBoardAndClassroom(request, env, method, path, { withTeacher, withStudent }, decodeSeg);
  if (boardRes) return boardRes;

  for (const [methods, re, role, handler] of PATTERN_ROUTES) {
    if (Array.isArray(methods) ? !methods.includes(method) : methods !== method) continue;
    const m = path.match(re);
    if (m) return dispatch(role, handler, request, env, m.slice(1).map(decodeSeg));
  }

  return errResponse('Not found', 404, 'NOT_FOUND', request, env);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (err) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[rehearsal-hw] unhandled error:', err?.stack || err);
      }
      return errResponse(
        'Something went wrong on the server. Please try again.',
        500,
        'INTERNAL_ERROR',
        request,
        env
      );
    }
  },

  async scheduled(event, env, ctx) {
    const job = runDailyCleanup(env).catch(err => {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[rehearsal-hw] daily cleanup failed:', err?.stack || err);
      }
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(job);
    } else {
      await job;
    }
  },
};
