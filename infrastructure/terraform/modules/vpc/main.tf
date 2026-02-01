resource "aws_vpc" "main" {
  cidr_block = var.cidr_block
  enable_dns_support = true
  enable_dns_hostnames = true

  tags ={
    Name ="${var.project_name}-vpc"
  }
}

resource "aws_subnet" "private_zone_1" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.1.0/24"
  availability_zone = var.zone_1
  tags = {
    Name= "${var.project_name}-private_zone_1"
    "kubernetes.io/role/internal-elb"              = "1"
    "kubernetes.io/${var.eks_name}" = "owned"
  }
}
resource "aws_subnet" "private_zone_2" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.2.0/24"
  availability_zone = var.zone_2
  tags = {
    Name= "${var.project_name}-private_zone_2"
    "kubernetes.io/role/internal-elb"              = "1"
    "kubernetes.io/${var.eks_name}" = "owned"
  }
}

resource "aws_subnet" "public_zone_1" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.3.0/24"
  availability_zone = var.zone_1
  map_public_ip_on_launch = true
  tags = {
    Name= "${var.project_name}-public_zone_1"
    "kubernetes.io/role/elb"              = "1"
    "kubernetes.io/${var.eks_name}" = "owned"
  }
}
resource "aws_subnet" "public_zone_2" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.4.0/24"
  availability_zone = var.zone_2
  map_public_ip_on_launch = true

  tags = {
    Name= "${var.project_name}-public_zone_2"
    "kubernetes.io/role/elb" = "1"
    "kubernetes.io/${var.eks_name}" = "owned"
  }
}


resource "aws_internet_gateway" "gw" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-gw"
  }
}

resource "aws_eip" "nat"{
    domain = "vpc"
    tags ={
        Name ="${var.project_name}-nat"
    }
}

resource "aws_nat_gateway" "nat"{
    allocation_id = aws_eip.nat.id
    subnet_id = aws_subnet.public_zone_1.id
    tags ={
        Name = "${var.project_name}-nat"
    }
    depends_on = [aws_internet_gateway.gw]
}

# Public Route Table
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.gw.id
  }

  tags = {
    Name = "${var.project_name}-public"
  }
}

# Private Route Table
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.nat.id
  }

  tags = {
    Name = "${var.project_name}-private"
  }
}
# Private subnets
resource "aws_route_table_association" "private_zone_1" {
  subnet_id      = aws_subnet.private_zone_1.id
  route_table_id = aws_route_table.private.id
}

resource "aws_route_table_association" "private_zone_2" {
  subnet_id      = aws_subnet.private_zone_2.id
  route_table_id = aws_route_table.private.id
}

# Public subnets
resource "aws_route_table_association" "public_zone_1" {
  subnet_id      = aws_subnet.public_zone_1.id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "public_zone_2" {
  subnet_id      = aws_subnet.public_zone_2.id
  route_table_id = aws_route_table.public.id
}


