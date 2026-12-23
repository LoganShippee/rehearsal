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

async function route(request, env) {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  // Normalize trailing slash (except root '/')
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  // ---------- CORS preflight
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }

  // ---------- Health & Privacy
  if (method === 'GET' && path === '/api/health') {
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

  // ---------- Visit counts from rehearsalmusic.com's own server (see visits.js)
  if (method === 'POST' && path === '/api/visit') return handleVisit(request, env);

  if (method === 'GET' && path === '/privacy') {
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

  // ---------- Teacher Auth
  if (method === 'POST' && path === '/api/auth/teacher/email/start') {
    return handleTeacherEmailStart(request, env);
  }
  if (method === 'POST' && path === '/api/auth/teacher/email/verify') {
    return handleTeacherEmailVerify(request, env);
  }
  if (method === 'POST' && path === '/api/auth/teacher/google') {
    return handleTeacherGoogleAuth(request, env);
  }
  if (method === 'POST' && path === '/api/auth/teacher/oauth/start') {
    return handleOAuthHandoffStart(request, env);
  }
  if (method === 'POST' && path === '/api/auth/teacher/oauth/complete') {
    return handleOAuthHandoffComplete(request, env);
  }
  if (method === 'POST' && path === '/api/auth/teacher/oauth/poll') {
    return handleOAuthHandoffPoll(request, env);
  }
  if (method === 'GET' && path === '/api/auth/teacher/me') {
    return withTeacher(request, env, auth => handleTeacherMe(request, env, auth));
  }
  if (method === 'POST' && path === '/api/auth/teacher/logout') {
    return withTeacher(request, env, auth => handleTeacherLogout(request, env, auth));
  }
  if (method === 'POST' && path === '/api/auth/teacher/logout-all') {
    return withTeacher(request, env, auth => handleTeacherLogoutAll(request, env, auth));
  }

  // ---------- Teacher settings backup (browser sign-in gate)
  if (path === '/api/teacher/data') {
    if (method === 'GET') return withTeacher(request, env, auth => handleGetTeacherData(request, env, auth));
    if (method === 'PUT') return withTeacher(request, env, auth => handlePutTeacherData(request, env, auth));
  }
  if (method === 'DELETE' && path === '/api/teacher/account') {
    return withTeacher(request, env, auth => handleDeleteTeacherAccount(request, env, auth));
  }
  if (method === 'POST' && path === '/api/teacher/start-trial') {
    return withTeacher(request, env, auth => handleStartTrial(request, env, auth));
  }

  // ---------- Student Auth
  if (method === 'POST' && path === '/api/auth/student/code') {
    return handleStudentCodeLogin(request, env);
  }
  if (method === 'POST' && path === '/api/auth/student/google') {
    return handleStudentGoogleLogin(request, env);
  }
  if (method === 'POST' && path === '/api/auth/student/link-google') {
    return withStudent(request, env, auth => handleStudentLinkGoogle(request, env, auth));
  }
  if (method === 'GET' && path === '/api/auth/student/me') {
    return withStudent(request, env, auth => handleStudentMe(request, env, auth));
  }
  if (method === 'POST' && path === '/api/auth/student/logout') {
    return withStudent(request, env, auth => handleStudentLogout(request, env, auth));
  }

  // ---------- Guest practice (Class Code only: games, sight reading, practice tracks; never homework)
  if (method === 'POST' && path === '/api/auth/guest/join') {
    return handleGuestJoin(request, env);
  }
  if (method === 'GET' && path === '/api/auth/guest/me') {
    return handleGuestMe(request, env);
  }

  // ---------- Roster-pick join (Class Code, then pick your name) and Google "Which one are you?"
  if (method === 'POST' && path === '/api/auth/student/roster/list') return handleRosterList(request, env);
  if (method === 'POST' && path === '/api/auth/student/roster/claim') return handleRosterClaim(request, env);
  if (method === 'POST' && path === '/api/auth/student/google/claim') return handleGoogleClaim(request, env);
  const joinRoute = path.match(/^\/api\/classes\/([^/]+)\/(devices|join-mode)$/);
  if (joinRoute) {
    const classId = decodeSeg(joinRoute[1]);
    if (joinRoute[2] === 'devices' && method === 'GET') return withTeacher(request, env, auth => handleListDevices(request, env, auth, classId));
    if (joinRoute[2] === 'devices' && method === 'POST') return withTeacher(request, env, auth => handleDecideDevice(request, env, auth, classId));
    if (joinRoute[2] === 'join-mode' && method === 'PUT') return withTeacher(request, env, auth => handleSetJoinMode(request, env, auth, classId));
  }

  // ---------- Billing & Admin PO Grants
  if (method === 'POST' && path === '/api/billing/checkout') {
    return withTeacher(request, env, auth => handleBillingCheckout(request, env, auth.teacher));
  }
  if (method === 'POST' && path === '/api/billing/portal') {
    return withTeacher(request, env, auth => handleBillingPortal(request, env, auth.teacher));
  }
  if (method === 'POST' && path === '/api/billing/refresh') {
    return withTeacher(request, env, auth => handleBillingRefresh(request, env, auth.teacher));
  }
  if (method === 'GET' && path === '/api/scan/access') return withTeacher(request, env, auth => handleScanAccess(request, env, auth));
  if (method === 'POST' && path === '/api/scan/used') return withTeacher(request, env, auth => handleScanUsed(request, env, auth));
  if (method === 'POST' && path === '/api/billing/webhook') {
    return handleStripeWebhook(request, env);
  }
  if (method === 'POST' && path === '/api/teacher/redeem-beta') {
    return withTeacher(request, env, auth => handleRedeemBeta(request, env, auth));
  }
  if (method === 'POST' && path === '/api/admin/po-grant') {
    return handleAdminPoGrant(request, env);
  }

  // ---------- Classes
  if (path === '/api/classes') {
    if (method === 'GET') return withTeacher(request, env, auth => handleListClasses(request, env, auth));
    if (method === 'POST') return withTeacher(request, env, auth => handleCreateClass(request, env, auth));
  }

  if (path === '/api/classes/order' && method === 'PUT') {
    return withTeacher(request, env, auth => handleReorderClasses(request, env, auth));
  }

  let m;

  // /api/classes/:classId
  if ((m = path.match(/^\/api\/classes\/([^/]+)$/))) {
    const classId = decodeSeg(m[1]);
    if (method === 'PATCH') return withTeacher(request, env, auth => handleUpdateClass(request, env, auth, classId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteClass(request, env, auth, classId));
  }

  // /api/classes/:classId/students
  if ((m = path.match(/^\/api\/classes\/([^/]+)\/students$/))) {
    const classId = decodeSeg(m[1]);
    if (method === 'GET') return withTeacher(request, env, auth => handleListStudents(request, env, auth, classId));
    if (method === 'POST') return withTeacher(request, env, auth => handleAddStudents(request, env, auth, classId));
  }

  // /api/classes/:classId/students/order (must come before /students/:studentId)
  if (method === 'PUT' && (m = path.match(/^\/api\/classes\/([^/]+)\/students\/order$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleReorderStudents(request, env, auth, classId));
  }

  // /api/classes/:classId/students/codes (teacher's "Show codes" toggle)
  if (method === 'GET' && (m = path.match(/^\/api\/classes\/([^/]+)\/students\/codes$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleListStudentCodes(request, env, auth, classId));
  }

  // /api/classes/:classId/test-student/open
  if (method === 'POST' && (m = path.match(/^\/api\/classes\/([^/]+)\/test-student\/open$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleOpenTestStudent(request, env, auth, classId));
  }

  // /api/classes/:classId/regenerate-codes (and /students/regenerate-codes alias)
  if (method === 'POST' && (m = path.match(/^\/api\/classes\/([^/]+)(?:\/students)?\/regenerate-codes$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleRegenerateClassCodes(request, env, auth, classId));
  }

  // /api/classes/:classId/revoke-sessions (and /students/revoke-sessions alias)
  if (method === 'POST' && (m = path.match(/^\/api\/classes\/([^/]+)(?:\/students)?\/revoke-sessions$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleRevokeClassSessions(request, env, auth, classId));
  }

  // /api/classes/:classId/students/:studentId
  if ((m = path.match(/^\/api\/classes\/([^/]+)\/students\/([^/]+)$/))) {
    const classId = decodeSeg(m[1]);
    const studentId = decodeSeg(m[2]);
    if (method === 'PATCH') return withTeacher(request, env, auth => handleUpdateStudent(request, env, auth, classId, studentId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteStudent(request, env, auth, classId, studentId));
  }

  // /api/classes/:classId/students/:studentId/regenerate-code
  if (method === 'POST' && (m = path.match(/^\/api\/classes\/([^/]+)\/students\/([^/]+)\/regenerate-code$/))) {
    const classId = decodeSeg(m[1]);
    const studentId = decodeSeg(m[2]);
    return withTeacher(request, env, auth => handleRegenerateStudentCode(request, env, auth, classId, studentId));
  }

  // /api/classes/:classId/students/:studentId/revoke-sessions
  if (method === 'POST' && (m = path.match(/^\/api\/classes\/([^/]+)\/students\/([^/]+)\/revoke-sessions$/))) {
    const classId = decodeSeg(m[1]);
    const studentId = decodeSeg(m[2]);
    return withTeacher(request, env, auth => handleRevokeStudentSessions(request, env, auth, classId, studentId));
  }

  // /api/classes/:classId/students/:studentId/export
  if (method === 'GET' && (m = path.match(/^\/api\/classes\/([^/]+)\/students\/([^/]+)\/export$/))) {
    const classId = decodeSeg(m[1]);
    const studentId = decodeSeg(m[2]);
    return withTeacher(request, env, auth => handleExportStudentData(request, env, auth, classId, studentId));
  }

  // /api/classes/:classId/assignments
  if ((m = path.match(/^\/api\/classes\/([^/]+)\/assignments$/))) {
    const classId = decodeSeg(m[1]);
    if (method === 'GET') return withTeacher(request, env, auth => handleListClassAssignments(request, env, auth, classId));
    if (method === 'POST') return withTeacher(request, env, auth => handleCreateAssignment(request, env, auth, classId));
  }

  // Practice tracks (free practice files shared with a class)
  if ((m = path.match(/^\/api\/classes\/([^/]+)\/practice-tracks$/))) {
    const classId = decodeSeg(m[1]);
    if (method === 'GET') return withTeacher(request, env, auth => handleListClassPracticeTracks(request, env, auth, classId));
    if (method === 'POST') return withTeacher(request, env, auth => handleUploadPracticeTrack(request, env, auth, classId));
  }
  if ((m = path.match(/^\/api\/practice-tracks\/([^/]+)$/))) {
    const trackId = decodeSeg(m[1]);
    if (method === 'PATCH') return withTeacher(request, env, auth => handleUpdatePracticeTrack(request, env, auth, trackId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeletePracticeTrack(request, env, auth, trackId));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/practice-tracks\/([^/]+)\/score$/))) {
    return handleDownloadPracticeTrackScore(request, env, decodeSeg(m[1]));
  }
  if (method === 'GET' && path === '/api/student/practice-tracks') {
    // Class Code guests may list practice tracks too (their class comes from the signed guest token).
    if (isGuestToken(getBearerToken(request))) {
      const g = await requireGuest(request, env);
      if (g.error) return g.error;
      return handleStudentListPracticeTracks(request, env, { student: { class_id: g.guest.class_id } });
    }
    return withStudent(request, env, auth => handleStudentListPracticeTracks(request, env, auth));
  }

  // Theory worksheets (questions are rebuilt and graded on the server)
  if ((m = path.match(/^\/api\/classes\/([^/]+)\/worksheets$/))) {
    const classId = decodeSeg(m[1]);
    if (method === 'GET') return withTeacher(request, env, auth => handleListClassWorksheets(request, env, auth, classId));
    if (method === 'POST') return withTeacher(request, env, auth => handleCreateWorksheet(request, env, auth, classId));
  }
  if ((m = path.match(/^\/api\/worksheets\/([^/]+)$/))) {
    const wsId = decodeSeg(m[1]);
    if (method === 'GET') return withTeacher(request, env, auth => handleGetWorksheet(request, env, auth, wsId));
    if (method === 'PATCH') return withTeacher(request, env, auth => handleUpdateWorksheet(request, env, auth, wsId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteWorksheet(request, env, auth, wsId));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/worksheets\/([^/]+)\/results$/))) {
    return withTeacher(request, env, auth => handleWorksheetResults(request, env, auth, decodeSeg(m[1])));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/worksheets\/([^/]+)\/results\.csv$/))) {
    return withTeacher(request, env, auth => handleWorksheetResultsCsv(request, env, auth, decodeSeg(m[1])));
  }
  if ((m = path.match(/^\/api\/worksheets\/([^/]+)\/students\/([^/]+)$/))) {
    const wsId = decodeSeg(m[1]), studentId = decodeSeg(m[2]);
    if (method === 'GET') return withTeacher(request, env, auth => handleWorksheetStudent(request, env, auth, wsId, studentId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteWorksheetStudentSubmissions(request, env, auth, wsId, studentId));
  }
  if (method === 'DELETE' && (m = path.match(/^\/api\/worksheets\/([^/]+)\/submissions\/([^/]+)$/))) {
    return withTeacher(request, env, auth => handleDeleteWorksheetSubmission(request, env, auth, decodeSeg(m[1]), decodeSeg(m[2])));
  }
  if (method === 'POST' && (m = path.match(/^\/api\/worksheets\/([^/]+)\/copy$/))) {
    return withTeacher(request, env, auth => handleCopyWorksheet(request, env, auth, decodeSeg(m[1])));
  }
  if (path === '/api/teacher/worksheet-shares') {
    if (method === 'POST') return withTeacher(request, env, auth => handleCreateShare(request, env, auth));
    if (method === 'GET') return withTeacher(request, env, auth => handleListShares(request, env, auth));
  }
  if ((m = path.match(/^\/api\/teacher\/worksheet-shares\/([^/]+)$/))) {
    if (method === 'GET') return withTeacher(request, env, auth => handleGetShare(request, env, auth, decodeSeg(m[1])));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleStopShare(request, env, auth, decodeSeg(m[1])));
  }
  if (path === '/api/teacher/worksheet-library') {
    if (method === 'GET') return withTeacher(request, env, auth => handleGetWsLibrary(request, env, auth));
    if (method === 'PUT') return withTeacher(request, env, auth => handlePutWsLibrary(request, env, auth));
  }
  if (method === 'GET' && path === '/api/student/worksheets') {
    return withStudent(request, env, auth => handleStudentListWorksheets(request, env, auth));
  }
  if ((m = path.match(/^\/api\/student\/worksheets\/([^/]+)$/))) {
    const wsId = decodeSeg(m[1]);
    if (method === 'GET') return withStudent(request, env, auth => handleStudentGetWorksheet(request, env, auth, wsId));
    if (method === 'POST') return withStudent(request, env, auth => handleStudentSubmitWorksheet(request, env, auth, wsId));
  }

  // /api/classes/:classId/gradebook & /api/classes/:classId/gradebook.csv
  if (method === 'GET' && (m = path.match(/^\/api\/classes\/([^/]+)\/gradebook$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleGetGradebook(request, env, auth, classId));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/classes\/([^/]+)\/gradebook\.csv$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleExportGradebookCsv(request, env, auth, classId));
  }
  if (method === 'PUT' && (m = path.match(/^\/api\/classes\/([^/]+)\/marks$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleSetMark(request, env, auth, classId));
  }
  if (method === 'GET' && (m = path.match(/^\/api\/classes\/([^/]+)\/activity$/))) {
    const classId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleClassActivity(request, env, auth, classId));
  }

  // Weekly leaderboards, class points bank and classroom (leaderboard.js, classroom.js)
  const boardRes = routeBoardAndClassroom(request, env, method, path, { withTeacher, withStudent }, decodeSeg);
  if (boardRes) return boardRes;

  // ---------- Teacher Assignments & Score Media
  if ((m = path.match(/^\/api\/assignments\/([^/]+)$/))) {
    const assignmentId = decodeSeg(m[1]);
    if (method === 'GET') return withTeacher(request, env, auth => handleGetAssignment(request, env, auth, assignmentId));
    if (method === 'PATCH') return withTeacher(request, env, auth => handleUpdateAssignment(request, env, auth, assignmentId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteAssignment(request, env, auth, assignmentId));
  }

  if ((m = path.match(/^\/api\/assignments\/([^/]+)\/score$/))) {
    const assignmentId = decodeSeg(m[1]);
    if (method === 'PUT' || method === 'POST') {
      return withTeacher(request, env, auth => handleUploadAssignmentScore(request, env, auth, assignmentId));
    }
    if (method === 'GET') {
      // Authorizes either owning teacher or enrolled student internally
      return handleDownloadAssignmentScore(request, env, assignmentId);
    }
  }

  if (method === 'GET' && (m = path.match(/^\/api\/assignments\/([^/]+)\/submissions$/))) {
    const assignmentId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleListAssignmentSubmissions(request, env, auth, assignmentId));
  }

  if (method === 'POST' && (m = path.match(/^\/api\/assignments\/([^/]+)\/preview$/))) {
    const assignmentId = decodeSeg(m[1]);
    return withTeacher(request, env, auth => handleCreateAssignmentPreview(request, env, auth, assignmentId));
  }

  // ---------- Stateless Teacher Preview Sandbox
  if (method === 'GET' && path === '/api/preview/assignment') {
    return handleGetPreviewAssignment(request, env);
  }
  if (method === 'GET' && path === '/api/preview/score') {
    return handleDownloadPreviewScore(request, env);
  }

  // ---------- Student Portal, Attempt Starts & Submissions
  const progMatch = path.match(/^\/api\/student\/progress\/([a-z_]+)$/);
  if (progMatch && (method === 'GET' || method === 'PUT')) {
    const fn = method === 'GET' ? handleGetProgress : handlePutProgress;
    return withStudent(request, env, auth => fn(request, env, auth, progMatch[1]));
  }

  if (method === 'POST' && path === '/api/student/activity') {
    if (isGuestToken(getBearerToken(request))) {
      const g = await requireGuest(request, env);
      if (g.error) return g.error;
      return handleStudentActivityPing(request, env, {
        isGuest: true,
        classId: g.guest.class_id,
        studentId: null,
      });
    }
    return withStudent(request, env, auth => handleStudentActivityPing(request, env, {
      isGuest: false,
      classId: auth.student.class_id,
      studentId: auth.student.student_id,
    }));
  }

  if (method === 'GET' && path === '/api/student/assignments') {
    return withStudent(request, env, auth => handleStudentListAssignments(request, env, auth));
  }

  if (method === 'GET' && (m = path.match(/^\/api\/student\/assignments\/([^/]+)$/))) {
    const assignmentId = decodeSeg(m[1]);
    return withStudent(request, env, auth => handleStudentGetAssignment(request, env, auth, assignmentId));
  }

  if (method === 'POST' && (m = path.match(/^\/api\/student\/assignments\/([^/]+)\/start$/))) {
    const assignmentId = decodeSeg(m[1]);
    return withStudent(request, env, auth => handleStartAttempt(request, env, auth, assignmentId));
  }

  if (method === 'POST' && (m = path.match(/^\/api\/student\/assignments\/([^/]+)\/submissions$/))) {
    const assignmentId = decodeSeg(m[1]);
    return withStudent(request, env, auth => handleSubmitAttempt(request, env, auth, assignmentId));
  }

  if (method === 'POST' && (m = path.match(/^\/api\/student\/assignments\/([^/]+)\/practice-progress$/))) {
    const assignmentId = decodeSeg(m[1]);
    return withStudent(request, env, auth => handleLogPracticeGoalProgress(request, env, auth, assignmentId));
  }

  // ---------- Submission Audio & Teacher Grading
  if ((m = path.match(/^\/api\/submissions\/([^/]+)\/audio$/))) {
    const submissionId = decodeSeg(m[1]);
    if (method === 'GET') {
      // Authorizes either owning teacher or submitting student internally
      return handleStreamSubmissionAudio(request, env, submissionId);
    }
    if (method === 'DELETE') {
      return withTeacher(request, env, auth => handleDeleteSubmissionAudio(request, env, auth, submissionId));
    }
  }

  if ((m = path.match(/^\/api\/submissions\/([^/]+)\/unsubmit$/))) {
    const submissionId = decodeSeg(m[1]);
    if (method === 'POST') return withStudent(request, env, auth => handleUnsubmitSubmission(request, env, auth, submissionId));
  }

  if ((m = path.match(/^\/api\/assignments\/([^/]+)\/students\/([^/]+)\/submissions$/))) {
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteAssignmentStudentSubmissions(request, env, auth, decodeSeg(m[1]), decodeSeg(m[2])));
  }

  if ((m = path.match(/^\/api\/submissions\/([^/]+)$/))) {
    const submissionId = decodeSeg(m[1]);
    if (method === 'PATCH') return withTeacher(request, env, auth => handleGradeSubmission(request, env, auth, submissionId));
    if (method === 'DELETE') return withTeacher(request, env, auth => handleDeleteSubmission(request, env, auth, submissionId));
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
