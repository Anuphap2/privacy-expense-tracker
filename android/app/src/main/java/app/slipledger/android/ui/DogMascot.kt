package app.slipledger.android.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private class MascotShape(
    val pathData: String,
    val fill: Color?,
    val stroke: Color?,
    val strokeWidth: Float
)

private const val VIEWBOX = 80f

// The part of the drawing shown while peeking, as in the web version
private const val PEEK_LEFT = 8f
private const val PEEK_TOP = 9f
private const val PEEK_WIDTH = 64f
private const val PEEK_HEIGHT = 50f

// Path data copied from the web mascot in src/components/DogMascot.tsx
private val MASCOT_SHAPES = listOf(
    MascotShape(
        "M20 33L16.5 14.5C16.1 12.2 18.6 10.6 20.6 12L33.5 21.5",
        Color(0xFFE08B35), Color(0xFF362A22), 2.6f
    ),
    MascotShape(
        "M21.8 29L19.8 17.8L29.2 24.4",
        Color(0xFFFFE6C2), null, 0f
    ),
    MascotShape(
        "M60 33L63.5 14.5C63.9 12.2 61.4 10.6 59.4 12L46.5 21.5",
        Color(0xFFE08B35), Color(0xFF362A22), 2.6f
    ),
    MascotShape(
        "M58.2 29L60.2 17.8L50.8 24.4",
        Color(0xFFFFE6C2), null, 0f
    ),
    MascotShape(
        "M15 44C15 28.5 26 21 40 21C54 21 65 28.5 65 44C65 55.5 55 63.5 40 63.5C25 63.5 15 55.5 15 44Z",
        Color(0xFFEDA14A), Color(0xFF362A22), 2.6f
    ),
    MascotShape(
        "M17.5 46C18.8 56.5 27.8 62.2 40 62.2C52.2 62.2 61.2 56.5 62.5 46C57.5 43.2 52 42.5 48 44.5C45.5 45.8 43 42.2 40 42.2C37 42.2 34.5 45.8 32 44.5C28 42.5 22.5 43.2 17.5 46Z",
        Color(0xFFFFF9EE), null, 0f
    ),
    MascotShape(
        "M27 33.5A3 2.2 0 1 0 33 33.5A3 2.2 0 1 0 27 33.5Z",
        Color(0xFFFFF9EE), null, 0f
    ),
    MascotShape(
        "M47 33.5A3 2.2 0 1 0 53 33.5A3 2.2 0 1 0 47 33.5Z",
        Color(0xFFFFF9EE), null, 0f
    ),
    MascotShape(
        "M26.1 40.5A3.4 3.4 0 1 0 32.9 40.5A3.4 3.4 0 1 0 26.1 40.5Z",
        Color(0xFF362A22), null, 0f
    ),
    MascotShape(
        "M29.6 39.2A1.2 1.2 0 1 0 32 39.2A1.2 1.2 0 1 0 29.6 39.2Z",
        Color(0xFFFFFFFF), null, 0f
    ),
    MascotShape(
        "M47.1 40.5A3.4 3.4 0 1 0 53.9 40.5A3.4 3.4 0 1 0 47.1 40.5Z",
        Color(0xFF362A22), null, 0f
    ),
    MascotShape(
        "M50.6 39.2A1.2 1.2 0 1 0 53 39.2A1.2 1.2 0 1 0 50.6 39.2Z",
        Color(0xFFFFFFFF), null, 0f
    ),
    MascotShape(
        "M18.8 47.2A4 2.4 0 1 0 26.8 47.2A4 2.4 0 1 0 18.8 47.2Z",
        Color(0xB8F8A3A3), null, 0f
    ),
    MascotShape(
        "M53.2 47.2A4 2.4 0 1 0 61.2 47.2A4 2.4 0 1 0 53.2 47.2Z",
        Color(0xB8F8A3A3), null, 0f
    ),
    MascotShape(
        "M36 46.5A4 2.8 0 1 0 44 46.5A4 2.8 0 1 0 36 46.5Z",
        Color(0xFF362A22), null, 0f
    ),
    MascotShape(
        "M35.5 51.2C37 53.2 38.8 53 40 51.2C41.2 53 43 53.2 44.5 51.2",
        null, Color(0xFF362A22), 2.3f
    ),
    MascotShape(
        "M38.2 52.8C38.2 55.2 41.8 55.2 41.8 52.8",
        Color(0xFFF48B94), Color(0xFF362A22), 1.6f
    ),
)

private val COLLAR_SHAPES = listOf(
    MascotShape(
        "M25.5 61.2C31.5 64.5 48.5 64.5 54.5 61.2",
        null, Color(0xFF17694A), 5.2f
    ),
    MascotShape(
        "M36 66.2A4 4 0 1 0 44 66.2A4 4 0 1 0 36 66.2Z",
        Color(0xFFF5B335), Color(0xFF362A22), 1.8f
    ),
    MascotShape(
        "M38.6 66.2A1.4 1.4 0 1 0 41.4 66.2A1.4 1.4 0 1 0 38.6 66.2Z",
        Color(0xFFFFF3C4), null, 0f
    )
)

private const val PAW_LEFT =
    "M23 53H24A6 6 0 0 1 30 59A6 6 0 0 1 24 65H23A6 6 0 0 1 17 59A6 6 0 0 1 23 53Z"
private const val PAW_RIGHT =
    "M56 53H57A6 6 0 0 1 63 59A6 6 0 0 1 57 65H56A6 6 0 0 1 50 59A6 6 0 0 1 56 53Z"

private val PAW_SHAPES = listOf(PAW_LEFT, PAW_RIGHT).map {
    MascotShape(it, Color(0xFFFFF9EE), Color(0xFF362A22), 2.4f)
}

private typealias ParsedShape = Pair<MascotShape, Path>

private fun parseShapes(shapes: List<MascotShape>): List<ParsedShape> =
    shapes.map { it to PathParser().parsePathString(it.pathData).toPath() }

private fun DrawScope.drawShapes(shapes: List<ParsedShape>) {
    for ((shape, path) in shapes) {
        shape.fill?.let { drawPath(path, color = it) }
        shape.stroke?.let {
            drawPath(
                path,
                color = it,
                style = Stroke(width = shape.strokeWidth, cap = StrokeCap.Round, join = StrokeJoin.Round)
            )
        }
    }
}

/** The dog on a round cream badge. */
@Composable
fun DogMascotBadge(
    size: Dp = 40.dp,
    modifier: Modifier = Modifier
) {
    val shapes = remember { parseShapes(MASCOT_SHAPES + COLLAR_SHAPES) }
    Canvas(modifier = modifier.size(size)) {
        scale(scale = this.size.minDimension / VIEWBOX, pivot = Offset.Zero) {
            drawCircle(color = Color(0xFFFFF0DC), radius = 38f, center = Offset(40f, 40f))
            drawShapes(shapes)
        }
    }
}

/** The dog looking over an edge, with its paws on it. Place it on the bottom of a panel. */
@Composable
fun PeekingDogMascot(
    width: Dp,
    modifier: Modifier = Modifier
) {
    val shapes = remember { parseShapes(MASCOT_SHAPES + PAW_SHAPES) }
    Canvas(modifier = modifier.size(width = width, height = width * PEEK_HEIGHT / PEEK_WIDTH).clipToBounds()) {
        scale(scale = this.size.width / PEEK_WIDTH, pivot = Offset.Zero) {
            translate(left = -PEEK_LEFT, top = -PEEK_TOP) {
                drawShapes(shapes)
            }
        }
    }
}
