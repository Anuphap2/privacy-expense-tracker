package app.slipledger.android.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdaterTest {

    @Test
    fun isNewerVersionComparesVersionCodes() {
        assertTrue(AppUpdater.isNewerVersion(16, 15))
        assertFalse(AppUpdater.isNewerVersion(15, 15))
        assertFalse(AppUpdater.isNewerVersion(14, 15))
    }

    @Test
    fun resolveTrustedDownloadUrlAcceptsSameOriginAndRelativePathsOnly() {
        val base = "https://privacy-expense-tracker.syncspace-api.workers.dev"
        assertEquals(
            "$base/downloads/dogsearch-latest.apk",
            AppUpdater.resolveTrustedDownloadUrl(base, "/downloads/dogsearch-latest.apk")
        )
        assertEquals(
            "$base/downloads/dogsearch-latest.apk",
            AppUpdater.resolveTrustedDownloadUrl("$base/", "$base/downloads/dogsearch-latest.apk")
        )
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, "https://evil.example/app.apk"))
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, "https://privacy-expense-tracker.syncspace-api.workers.dev.evil.example/downloads/app.apk"))
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, "https://privacy-expense-tracker.syncspace-api.workers.dev@evil.example/downloads/app.apk"))
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, "/downloads/../other/app.apk"))
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, "/other/app.apk"))
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, "http://privacy-expense-tracker.syncspace-api.workers.dev/downloads/app.apk"))
        assertNull(AppUpdater.resolveTrustedDownloadUrl(base, ""))
    }

    @Test
    fun sha256HexMatchesStandardDigestAndValidationRejectsBlankOrMalformed() {
        val digest = AppUpdater.sha256Hex("hello".toByteArray(Charsets.UTF_8))
        assertEquals(
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
            digest
        )
        assertTrue(AppUpdater.isValidSha256(digest))
        assertFalse(AppUpdater.isValidSha256(""))
        assertFalse(AppUpdater.isValidSha256("not-a-valid-sha256"))
    }
}
