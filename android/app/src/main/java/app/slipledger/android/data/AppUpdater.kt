package app.slipledger.android.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class AppReleaseInfo(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val sha256: String,
    val notes: String
)

sealed class UpdateCheckResult {
    data class Available(val release: AppReleaseInfo) : UpdateCheckResult()
    data class UpToDate(val currentVersionName: String) : UpdateCheckResult()
    data class Failed(val message: String) : UpdateCheckResult()
}

sealed class UpdateDownloadResult {
    data class Downloaded(val file: File) : UpdateDownloadResult()
    data class Failed(val message: String) : UpdateDownloadResult()
}

/**
 * Origin-pinned, SHA-256 verified in-app APK updater for DogSearch.
 * Fetches metadata from `<baseUrl>/downloads/latest.json`, verifies the APK download URL
 * stays strictly on the same trusted origin, checks SHA-256 integrity, and hands off
 * to Android's system Package Installer via FileProvider.
 */
object AppUpdater {
    private const val TAG = "AppUpdater"
    private const val UPDATES_SUBDIR = "updates"
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 20_000
    private const val DOWNLOAD_READ_TIMEOUT_MS = 45_000

    private val SHA256_HEX_REGEX = Regex("^[0-9a-f]{64}$")

    fun isNewerVersion(remoteVersionCode: Int, currentVersionCode: Int): Boolean =
        remoteVersionCode > currentVersionCode

    fun isValidSha256(value: String): Boolean = SHA256_HEX_REGEX.matches(value.trim().lowercase())

    /**
     * Resolves a relative `/downloads/...` path or validates an absolute URL so an APK
     * can never be downloaded from an untrusted third-party host or via path traversal.
     */
    fun resolveTrustedDownloadUrl(baseUrl: String, rawUrl: String): String? {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return null
        val baseUri = runCatching { java.net.URI(baseUrl.trim().trimEnd('/') + "/") }.getOrNull() ?: return null
        if (baseUri.scheme?.lowercase() != "https" || baseUri.host.isNullOrBlank()) return null

        val targetUri = runCatching {
            val candidate = if (trimmed.startsWith("/")) {
                baseUri.resolve(trimmed)
            } else {
                java.net.URI(trimmed)
            }
            candidate.normalize()
        }.getOrNull() ?: return null

        if (targetUri.scheme?.lowercase() != "https") return null
        if (targetUri.userInfo != null) return null
        val basePort = if (baseUri.port == -1) 443 else baseUri.port
        val targetPort = if (targetUri.port == -1) 443 else targetUri.port
        if (!targetUri.host.equals(baseUri.host, ignoreCase = true) || targetPort != basePort) {
            return null
        }
        val path = targetUri.rawPath.orEmpty()
        if (!path.startsWith("/downloads/") || path.contains("..")) return null
        return targetUri.toASCIIString()
    }

    fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun checkForUpdate(
        baseUrl: String,
        currentVersionCode: Int,
        currentVersionName: String
    ): UpdateCheckResult {
        val normalizedBase = baseUrl.trimEnd('/')
        val metadataUrl = "$normalizedBase/downloads/latest.json?t=${System.currentTimeMillis()}"
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(metadataUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Cache-Control", "no-cache")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                return UpdateCheckResult.Failed("ตรวจหาอัปเดตไม่สำเร็จ (HTTP $code)")
            }
            val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }.trimStart('\uFEFF')
            val json = JSONObject(body)
            val remoteCode = json.optInt("versionCode", 0)
            val remoteName = json.optString("versionName", "").trim()
            val rawDownloadUrl = json.optString("downloadUrl", "").trim()
            val sha256 = json.optString("sha256", "").trim().lowercase()
            val notes = json.optString("notes", "").trim()

            val trustedUrl = resolveTrustedDownloadUrl(normalizedBase, rawDownloadUrl)
            if (remoteCode <= 0 || remoteName.isEmpty() || trustedUrl == null || !isValidSha256(sha256)) {
                return UpdateCheckResult.Failed("ข้อมูลอัปเดตไม่ถูกต้อง")
            }

            if (!isNewerVersion(remoteCode, currentVersionCode)) {
                return UpdateCheckResult.UpToDate(currentVersionName)
            }

            UpdateCheckResult.Available(
                AppReleaseInfo(
                    versionCode = remoteCode,
                    versionName = remoteName,
                    downloadUrl = trustedUrl,
                    sha256 = sha256,
                    notes = notes
                )
            )
        } catch (e: Exception) {
            Log.w(TAG, "Update check failed: ${e.javaClass.simpleName}")
            UpdateCheckResult.Failed("เชื่อมต่อเพื่อตรวจอัปเดตไม่ได้")
        } finally {
            conn?.disconnect()
        }
    }

    fun downloadApk(
        context: Context,
        release: AppReleaseInfo,
        onProgress: (Float) -> Unit
    ): UpdateDownloadResult {
        if (!isValidSha256(release.sha256)) {
            return UpdateDownloadResult.Failed("ข้อมูลตรวจสอบไฟล์อัปเดตไม่สมบูรณ์")
        }
        val updatesDir = File(context.cacheDir, UPDATES_SUBDIR).apply { mkdirs() }
        // Clean stale APKs before downloading so cache never grows unbounded
        updatesDir.listFiles()?.forEach { runCatching { it.delete() } }

        val targetFile = File(updatesDir, "dogsearch-${release.versionCode}.apk")
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(release.downloadUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = DOWNLOAD_READ_TIMEOUT_MS
                instanceFollowRedirects = false
                setRequestProperty("Cache-Control", "no-cache")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                return UpdateDownloadResult.Failed("ดาวน์โหลดไม่สำเร็จ (HTTP $code)")
            }

            val totalBytes = conn.contentLengthLong.coerceAtLeast(0L)
            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            var lastReportedPct = -1

            conn.inputStream.use { input ->
                FileOutputStream(targetFile).use { output ->
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read
                        if (totalBytes > 0L) {
                            val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            if (pct != lastReportedPct) {
                                lastReportedPct = pct
                                onProgress(pct / 100f)
                            }
                        }
                    }
                    output.flush()
                }
            }

            val computedHash = digest.digest().joinToString("") { "%02x".format(it) }
            if (computedHash != release.sha256.trim().lowercase()) {
                runCatching { targetFile.delete() }
                return UpdateDownloadResult.Failed("ไฟล์อัปเดตไม่สมบูรณ์ ลองโหลดใหม่อีกครั้ง")
            }

            onProgress(1f)
            UpdateDownloadResult.Downloaded(targetFile)
        } catch (e: Exception) {
            runCatching { targetFile.delete() }
            Log.w(TAG, "APK download failed: ${e.javaClass.simpleName}")
            UpdateDownloadResult.Failed("ดาวน์โหลดไฟล์อัปเดตไม่สำเร็จ")
        } finally {
            conn?.disconnect()
        }
    }

    fun canRequestPackageInstalls(context: Context): Boolean =
        context.packageManager.canRequestPackageInstalls()

    fun openInstallPermissionSettings(context: Context) {
        val intent = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}")
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
    }

    /**
     * Launches the Android system Package Installer for the downloaded APK.
     * Returns false if the user still needs to grant the one-time "Install unknown apps" toggle.
     */
    fun launchInstaller(context: Context, apkFile: File): Boolean {
        if (!canRequestPackageInstalls(context)) {
            openInstallPermissionSettings(context)
            return false
        }
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        return true
    }
}
