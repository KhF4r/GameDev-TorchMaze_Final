pub const EPS: f64 = 1e-6;

#[derive(Clone, Debug, PartialEq)]
pub struct Matrix {
    pub rows: usize,
    pub cols: usize,
    pub data: Vec<f64>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum NonHomogenSolution {
    Unique(Vec<f64>),
    Infinite,
    Inconsistent,
}
#[derive(Clone, Debug, PartialEq)]
pub enum HomogenSolution {
    TrivialOnly,
    NonTrivial(Vec<f64>),
}

impl Matrix {
    pub fn new(rows: usize, cols: usize, data: Vec<f64>) -> Self {
        assert_eq!(rows.checked_mul(cols), Some(data.len()));
        Self { rows, cols, data }
    }
    pub fn get(&self, row: usize, col: usize) -> f64 {
        assert!(row < self.rows && col < self.cols);
        self.data[row * self.cols + col]
    }
    pub fn set(&mut self, row: usize, col: usize, value: f64) {
        assert!(row < self.rows && col < self.cols);
        self.data[row * self.cols + col] = value;
    }
    pub fn multiply(&self, rhs: &Matrix) -> Option<Matrix> {
        if self.cols != rhs.rows {
            return None;
        }
        let mut data = vec![0.0; self.rows * rhs.cols];
        for i in 0..self.rows {
            for k in 0..self.cols {
                let lhs_ik = self.get(i, k);
                for j in 0..rhs.cols {
                    data[i * rhs.cols + j] += lhs_ik * rhs.get(k, j);
                }
            }
        }
        Some(Matrix::new(self.rows, rhs.cols, data))
    }
    pub fn transpose(&self) -> Matrix {
        let mut data = vec![0.0; self.cols * self.rows];
        for i in 0..self.rows {
            for j in 0..self.cols {
                data[j * self.rows + i] = self.get(i, j);
            }
        }
        Matrix::new(self.cols, self.rows, data)
    }
    pub fn det_obe(&self) -> Option<f64> {
        if self.rows != self.cols {
            return None;
        }
        let n = self.rows;
        let mut m = self.clone();
        let mut sign = 1.0;
        for col in 0..n {
            let (pivot_row, max_abs) = find_pivot_row(&m, col, col);
            if max_abs <= EPS {
                return Some(0.0);
            }
            if pivot_row != col {
                swap_rows(&mut m, col, pivot_row, col);
                sign = -sign;
            }
            let pivot = m.get(col, col);
            for r in (col + 1)..n {
                let factor = m.get(r, col) / pivot;
                m.set(r, col, 0.0);
                for c in (col + 1)..n {
                    let updated = m.get(r, c) - factor * m.get(col, c);
                    m.set(r, c, updated);
                }
            }
        }
        let mut det = sign;
        for i in 0..n {
            det *= m.get(i, i);
        }
        Some(det)
    }
    pub fn inverse_gauss_jordan(&self) -> Option<Matrix> {
        if self.rows != self.cols {
            return None;
        }
        let n = self.rows;
        let mut left = self.clone();
        let mut right_data = vec![0.0; n * n];
        for i in 0..n {
            right_data[i * n + i] = 1.0;
        }
        let mut right = Matrix::new(n, n, right_data);

        for col in 0..n {
            let (pivot_row, max_abs) = find_pivot_row(&left, col, col);
            if max_abs <= EPS {
                return None;
            }
            if pivot_row != col {
                swap_rows(&mut left, col, pivot_row, 0);
                swap_rows(&mut right, col, pivot_row, 0);
            }
            let pivot = left.get(col, col);
            for c in 0..n {
                left.set(col, c, left.get(col, c) / pivot);
                right.set(col, c, right.get(col, c) / pivot);
            }
            left.set(col, col, 1.0);

            for r in 0..n {
                if r == col {
                    continue;
                }
                let factor = left.get(r, col);
                if factor.abs() > 0.0 {
                    for c in 0..n {
                        left.set(r, c, left.get(r, c) - factor * left.get(col, c));
                        right.set(r, c, right.get(r, c) - factor * right.get(col, c));
                    }
                    left.set(r, col, 0.0);
                }
            }
        }
        Some(right)
    }
    pub fn rank_and_nullity(&self) -> (usize, usize) {
        let (_, _, pivots) = rref_system(self, None);
        let rank = pivots.len();
        (rank, self.cols - rank)
    }
}

fn find_pivot_row(m: &Matrix, start_row: usize, col: usize) -> (usize, f64) {
    let mut best_row = start_row;
    let mut max_abs = m.get(start_row, col).abs();
    for r in (start_row + 1)..m.rows {
        let val = m.get(r, col).abs();
        if val > max_abs {
            max_abs = val;
            best_row = r;
        }
    }
    (best_row, max_abs)
}

fn swap_rows(m: &mut Matrix, r1: usize, r2: usize, start_col: usize) {
    for c in start_col..m.cols {
        let tmp = m.get(r1, c);
        m.set(r1, c, m.get(r2, c));
        m.set(r2, c, tmp);
    }
}

/// Computes the reduced row echelon form of `a` (and optional RHS vector `b`),
/// returning `(rref_a, transformed_b, pivot_columns)`.
fn rref_system(a: &Matrix, b: Option<&[f64]>) -> (Matrix, Vec<f64>, Vec<usize>) {
    let mut m = a.clone();
    let mut rhs = match b {
        Some(slice) => {
            assert_eq!(slice.len(), a.rows);
            slice.to_vec()
        }
        None => Vec::new(),
    };
    let has_rhs = b.is_some();
    let mut pivots = Vec::new();
    let mut pivot_row = 0;

    for col in 0..a.cols {
        if pivot_row >= a.rows {
            break;
        }
        let (best_row, max_abs) = find_pivot_row(&m, pivot_row, col);
        if max_abs <= EPS {
            continue;
        }
        if best_row != pivot_row {
            swap_rows(&mut m, pivot_row, best_row, col);
            if has_rhs {
                rhs.swap(pivot_row, best_row);
            }
        }
        let pivot = m.get(pivot_row, col);
        for c in col..a.cols {
            m.set(pivot_row, c, m.get(pivot_row, c) / pivot);
        }
        m.set(pivot_row, col, 1.0);
        if has_rhs {
            rhs[pivot_row] /= pivot;
        }

        for r in 0..a.rows {
            if r == pivot_row {
                continue;
            }
            let factor = m.get(r, col);
            if factor.abs() > 0.0 {
                for c in col..a.cols {
                    m.set(r, c, m.get(r, c) - factor * m.get(pivot_row, c));
                }
                m.set(r, col, 0.0);
                if has_rhs {
                    rhs[r] -= factor * rhs[pivot_row];
                }
            }
        }
        pivots.push(col);
        pivot_row += 1;
    }

    (m, rhs, pivots)
}

pub fn solve_spl_non_homogen(a: &Matrix, b: &[f64]) -> NonHomogenSolution {
    let (_, rhs, pivots) = rref_system(a, Some(b));
    let rank = pivots.len();
    if rhs[rank..].iter().any(|&val| val.abs() > EPS) {
        return NonHomogenSolution::Inconsistent;
    }
    if rank == a.cols {
        NonHomogenSolution::Unique(rhs[..rank].to_vec())
    } else {
        NonHomogenSolution::Infinite
    }
}
pub fn solve_spl_homogen(a: &Matrix) -> HomogenSolution {
    let (rref, _, pivots) = rref_system(a, None);
    let rank = pivots.len();
    if rank == a.cols {
        return HomogenSolution::TrivialOnly;
    }
    let free_col = (0..a.cols)
        .find(|c| !pivots.contains(c))
        .expect("rank < cols guarantees at least one free column");
    let mut v = vec![0.0; a.cols];
    v[free_col] = 1.0;
    for (row_idx, &p_col) in pivots.iter().enumerate() {
        v[p_col] = -rref.get(row_idx, free_col);
    }
    HomogenSolution::NonTrivial(v)
}
pub fn cross_product_3d(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[cfg(test)]
mod tests;
