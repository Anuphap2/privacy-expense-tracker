package app.slipledger.android.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Crisp custom vector DogSearch pup mascot rendered directly with Compose Canvas (zero bitmap allocations).
 */
@Composable
fun DogMascotBadge(
    size: Dp = 40.dp,
    modifier: Modifier = Modifier
) {
    Canvas(modifier = modifier.size(size)) {
        val s = this.size.minDimension / 64f
        val ink = Color(0xFF292524)
        val fur = Color(0xFFE59842)
        val earDark = Color(0xFFD9822B)
        val cream = Color(0xFFFFF7E6)
        val badgeBg = Color(0xFFECF7EE)
        val forest = Color(0xFF166534)
        val gold = Color(0xFFF59E0B)
        val blush = Color(0xFFF4A3A3)

        // Badge circle
        drawCircle(color = badgeBg, radius = 30f * s, center = Offset(32f * s, 32f * s))
        drawCircle(
            color = forest,
            radius = 30f * s,
            center = Offset(32f * s, 32f * s),
            style = Stroke(width = 2f * s)
        )

        // Left ear
        val leftEar = Path().apply {
            moveTo(15f * s, 26f * s)
            lineTo(13.5f * s, 11.5f * s)
            lineTo(26.5f * s, 18f * s)
            close()
        }
        drawPath(leftEar, color = earDark)
        drawPath(leftEar, color = ink, style = Stroke(width = 2f * s, join = StrokeJoin.Round))

        // Right ear
        val rightEar = Path().apply {
            moveTo(49f * s, 26f * s)
            lineTo(50.5f * s, 11.5f * s)
            lineTo(37.5f * s, 18f * s)
            close()
        }
        drawPath(rightEar, color = earDark)
        drawPath(rightEar, color = ink, style = Stroke(width = 2f * s, join = StrokeJoin.Round))

        // Head oval
        drawOval(
            color = fur,
            topLeft = Offset(13f * s, 18f * s),
            size = Size(38f * s, 33f * s)
        )
        drawOval(
            color = ink,
            topLeft = Offset(13f * s, 18f * s),
            size = Size(38f * s, 33f * s),
            style = Stroke(width = 2.2f * s)
        )

        // Cream lower cheeks
        drawOval(
            color = cream,
            topLeft = Offset(16f * s, 33f * s),
            size = Size(32f * s, 17f * s)
        )

        // Eyebrow dots
        drawCircle(color = cream, radius = 2f * s, center = Offset(24f * s, 26.5f * s))
        drawCircle(color = cream, radius = 2f * s, center = Offset(40f * s, 26.5f * s))

        // Eyes with tiny highlights
        drawCircle(color = ink, radius = 2.7f * s, center = Offset(24f * s, 32f * s))
        drawCircle(color = Color.White, radius = 0.9f * s, center = Offset(25f * s, 31f * s))
        drawCircle(color = ink, radius = 2.7f * s, center = Offset(40f * s, 32f * s))
        drawCircle(color = Color.White, radius = 0.9f * s, center = Offset(41f * s, 31f * s))

        // Blushes
        drawOval(
            color = blush.copy(alpha = 0.7f),
            topLeft = Offset(16f * s, 35.5f * s),
            size = Size(5.2f * s, 3.2f * s)
        )
        drawOval(
            color = blush.copy(alpha = 0.7f),
            topLeft = Offset(42.8f * s, 35.5f * s),
            size = Size(5.2f * s, 3.2f * s)
        )

        // Nose & smile
        drawOval(
            color = ink,
            topLeft = Offset(28.8f * s, 35f * s),
            size = Size(6.4f * s, 4.4f * s)
        )
        val smile = Path().apply {
            moveTo(28.2f * s, 41.2f * s)
            quadraticTo(30.1f * s, 43.2f * s, 32f * s, 41.2f * s)
            quadraticTo(33.9f * s, 43.2f * s, 35.8f * s, 41.2f * s)
        }
        drawPath(smile, color = ink, style = Stroke(width = 2f * s, cap = StrokeCap.Round))

        // Forest collar & gold tag
        drawLine(
            color = forest,
            start = Offset(22f * s, 50f * s),
            end = Offset(42f * s, 50f * s),
            strokeWidth = 4f * s,
            cap = StrokeCap.Round
        )
        drawCircle(color = gold, radius = 3f * s, center = Offset(32f * s, 53.5f * s))
        drawCircle(
            color = ink,
            radius = 3f * s,
            center = Offset(32f * s, 53.5f * s),
            style = Stroke(width = 1.4f * s)
        )
    }
}
